//! Versioned save format, compatible with `src/game/save.ts`.

use crate::economy::create_default_save;
use crate::format::js_number;
use crate::SaveData;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Map, Value};

pub const SAVE_STORAGE_KEY: &str = "infinite_spin_save_v1";
pub const SAVE_BACKUP_KEY: &str = "infinite_spin_save_backup_v1";

/// Writes JSON the way `JSON.stringify` does, so checksums agree with the web build.
pub fn js_stringify(v: &Value) -> String {
    match v {
        Value::Number(n) => n.as_f64().map_or_else(|| "null".into(), js_number),
        Value::Array(a) => {
            format!(
                "[{}]",
                a.iter().map(js_stringify).collect::<Vec<_>>().join(",")
            )
        }
        Value::Object(o) => {
            let body: Vec<_> = o
                .iter()
                .map(|(k, v)| format!("{}:{}", Value::from(k.as_str()), js_stringify(v)))
                .collect();
            format!("{{{}}}", body.join(","))
        }
        other => other.to_string(),
    }
}

/// FNV-1a over UTF-16 code units.
pub fn checksum(text: &str) -> String {
    let hash = text.encode_utf16().fold(0x811c_9dc5_u32, |h, u| {
        (h ^ u32::from(u)).wrapping_mul(0x0100_0193)
    });
    format!("{hash:08x}")
}

fn number(v: Option<&Value>, fallback: f64) -> f64 {
    v.and_then(Value::as_f64)
        .filter(|x| x.is_finite() && *x >= 0.0)
        .unwrap_or(fallback)
}

fn strings(v: Option<&Value>) -> Vec<String> {
    let items = v.and_then(Value::as_array).into_iter().flatten();
    items.filter_map(|x| x.as_str().map(String::from)).collect()
}

fn numeric_map(v: Option<&Value>) -> Value {
    let entries = v.and_then(Value::as_object).into_iter().flatten();
    Value::Object(
        entries
            .filter(|(_, v)| v.is_number())
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect(),
    )
}

fn merged(base: &Value, over: Option<&Value>) -> Value {
    let mut out: Map<String, Value> = base.as_object().cloned().unwrap_or_default();
    for (k, v) in over.and_then(Value::as_object).into_iter().flatten() {
        out.insert(k.clone(), v.clone());
    }
    Value::Object(out)
}

/// Sanitises untrusted save JSON. `None` if it is not a version 1 save.
pub fn validate_payload(raw: &Value, now_ms: f64) -> Option<SaveData> {
    let c = raw.as_object()?;
    if c.get("version").and_then(Value::as_f64) != Some(1.0) {
        return None;
    }
    let cur = c.get("currencies")?.as_object()?;
    let base = create_default_save(now_ms);
    let stats = c.get("stats").and_then(Value::as_object);
    let stat = |k: &str| stats.and_then(|s| s.get(k));
    let num = |k: &str| number(c.get(k), 0.0);

    let mut tier_ids = strings(c.get("unlockedTierIds"));
    for key in ["bearingUpgrades", "bodyUpgrades"] {
        for (id, lvl) in c.get(key).and_then(Value::as_object).into_iter().flatten() {
            if lvl.as_f64().is_some_and(|l| l > 0.0) {
                tier_ids.push(id.clone());
            }
        }
    }
    let mut seen = std::collections::HashSet::new();
    tier_ids.retain(|id| seen.insert(id.clone()));

    let mut tunings = vec!["tune_balanced".to_string()];
    for t in strings(c.get("unlockedTunings")) {
        if !tunings.contains(&t) {
            tunings.push(t);
        }
    }
    let text = |k: &str, fallback: &str| {
        c.get(k)
            .and_then(Value::as_str)
            .unwrap_or(fallback)
            .to_string()
    };
    let non_empty = |k: &str, fallback: &[String]| match c.get(k).and_then(Value::as_array) {
        Some(a) if !a.is_empty() => strings(c.get(k)),
        _ => fallback.to_vec(),
    };
    let mut equipped = base.equipped.clone();
    for (slot, id) in c
        .get("equipped")
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
    {
        if let Some(id) = id.as_str() {
            equipped.insert(slot.clone(), id.to_string());
        }
    }
    let list = |v: Option<&Value>, max: usize| -> Vec<Value> {
        v.and_then(Value::as_array)
            .into_iter()
            .flatten()
            .take(max)
            .cloned()
            .collect()
    };
    let game_stats = match stats {
        None => serde_json::to_value(&base.stats).ok()?,
        Some(_) => {
            let n = |k: &str| number(stat(k), 0.0);
            let fraction = stat("fractionalRevolutions")
                .and_then(Value::as_f64)
                .unwrap_or(0.0);
            json!({
                "totalSpins": n("totalSpins"),
                "totalRevolutions": n("totalRevolutions"),
                "fractionalRevolutions": fraction.clamp(-0.999999, 0.999999),
                "totalSpinTimeSec": n("totalSpinTimeSec"),
                "longestSpinSec": n("longestSpinSec"),
                "peakRpmEver": n("peakRpmEver"),
                "lifetimeSpinPoints": n("lifetimeSpinPoints"),
                "lifetimeResearchData": n("lifetimeResearchData"),
                "lifetimeMaterials": n("lifetimeMaterials"),
                "bestStabilityAtHighRpm": n("bestStabilityAtHighRpm"),
                "totalMaintenanceCount": n("totalMaintenanceCount"),
                "spinHistory": list(stat("spinHistory"), 40),
            })
        }
    };
    let tuning = text("activeTuningId", "");

    serde_json::from_value(json!({
        "version": 1,
        "savedAt": number(c.get("savedAt"), now_ms),
        "currencies": {
            "spinPoints": number(cur.get("spinPoints"), 0.0),
            "researchData": number(cur.get("researchData"), 0.0),
            "materials": number(cur.get("materials"), 0.0),
            "revolutions": number(cur.get("revolutions"), number(stat("totalRevolutions"), 0.0).floor()),
            "prestigeTokens": number(cur.get("prestigeTokens"), 0.0),
        },
        "bearingUpgrades": numeric_map(c.get("bearingUpgrades")),
        "bodyUpgrades": numeric_map(c.get("bodyUpgrades")),
        "unlockedTierIds": tier_ids,
        "calibrationLevels": numeric_map(c.get("calibrationLevels")),
        "unlockedTunings": tunings,
        "activeTuningId": if tuning.is_empty() { "tune_balanced".into() } else { tuning },
        "unlockedMaterials": non_empty("unlockedMaterials", &base.unlocked_materials),
        "selectedMaterialId": text("selectedMaterialId", &base.selected_material_id),
        "unlockedEquipment": non_empty("unlockedEquipment", &base.unlocked_equipment),
        "equipmentLevels": numeric_map(c.get("equipmentLevels")),
        "equipped": equipped,
        "evolutions": numeric_map(c.get("evolutions")),
        "evolutionHistory": list(c.get("evolutionHistory"), 120),
        "research": strings(c.get("research")),
        "prestigeCount": num("prestigeCount"),
        "prestigeTier": num("prestigeTier"),
        "prestigeUpgrades": numeric_map(c.get("prestigeUpgrades")),
        "completedChallenges": strings(c.get("completedChallenges")),
        "claimedMilestones": strings(c.get("claimedMilestones")),
        "bearingCondition": number(c.get("bearingCondition"), 82.0).clamp(12.0, 100.0),
        "mechanicalCondition": number(c.get("mechanicalCondition"), 88.0).clamp(20.0, 100.0),
        "stats": game_stats,
        "audio": merged(&base.audio, c.get("audio")),
        "graphics": merged(&base.graphics, c.get("graphics")),
        "activeTechnique": text("activeTechnique", &base.active_technique),
    }))
    .ok()
}

pub fn serialize(save: &SaveData, now_ms: f64) -> String {
    let stamped = SaveData {
        saved_at: now_ms,
        ..save.clone()
    };
    let payload = serde_json::to_value(stamped).expect("save is valid JSON");
    let sum = checksum(&js_stringify(&payload));
    js_stringify(&json!({
        "magic": "INFINITE_SPIN_SAVE", "version": 1, "checksum": sum, "payload": payload,
    }))
}

/// Accepts raw JSON or a Base64 export.
pub fn deserialize(raw: &str, now_ms: f64) -> Result<SaveData, &'static str> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Save data is empty.");
    }
    let text = if trimmed.starts_with('{') {
        trimmed.to_string()
    } else {
        let bytes = STANDARD
            .decode(trimmed)
            .map_err(|_| "Unrecognized save format (expected JSON or Base64 string).")?;
        bytes.into_iter().map(char::from).collect()
    };
    let parsed: Value = serde_json::from_str(&text).map_err(|_| "Could not parse save JSON.")?;
    if parsed["magic"] == "INFINITE_SPIN_SAVE" && !parsed["payload"].is_null() {
        if parsed["checksum"] != checksum(&js_stringify(&parsed["payload"])).as_str() {
            return Err("Save checksum mismatch — data may be corrupted or edited.");
        }
        return validate_payload(&parsed["payload"], now_ms)
            .ok_or("Save payload structure is invalid.");
    }
    validate_payload(&parsed, now_ms).ok_or("JSON does not contain a valid INFINITE SPIN save.")
}

/// `None` if the save holds characters outside Latin-1 (the web `btoa` rejects them too).
pub fn export_base64(save: &SaveData, now_ms: f64) -> Option<String> {
    let bytes: Option<Vec<u8>> = serialize(save, now_ms)
        .chars()
        .map(|c| u8::try_from(u32::from(c)).ok())
        .collect();
    bytes.map(|b| STANDARD.encode(b))
}
