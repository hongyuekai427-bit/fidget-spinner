//! TypeScript-compatible V1 save normalization.
//! Hosts own persistence and supply the current timestamp. Normalization is
//! performed field-by-field from JSON values before constructing the payload.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

pub type SaveDataV1 = Value;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedEnvelope { pub magic: String, pub version: u32, pub checksum: String, pub payload: SaveDataV1 }

#[derive(Debug, Clone, PartialEq)]
pub enum SaveDecodeError { InvalidJson(String), UnsupportedVersion(u64), MissingCurrencies, ChecksumMismatch }
impl std::fmt::Display for SaveDecodeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InvalidJson(e) => write!(f, "Could not parse save JSON: {e}"),
            Self::UnsupportedVersion(v) => write!(f, "Unsupported save version: {v}"),
            Self::MissingCurrencies => write!(f, "Save payload is missing currencies."),
            Self::ChecksumMismatch => write!(f, "Save checksum mismatch — data may be corrupted or edited."),
        }
    }
}
impl std::error::Error for SaveDecodeError {}

fn default_equipped() -> Value {
    serde_json::json!({"bearing":"eq_br_rusted","body":"eq_body_tri_cheap","armWeights":"eq_aw_none",
      "centerHub":"eq_hub_plastic","outerWeights":"eq_ow_none","lubricant":"eq_lube_grease",
      "coating":"eq_coat_raw","balanceSystem":"eq_bal_none","stabilizer":"eq_stab_none","accessory":"eq_acc_none"})
}
fn default_unlocked_equipment() -> Value {
    serde_json::json!(["eq_br_rusted","eq_body_tri_cheap","eq_aw_none","eq_hub_plastic","eq_ow_none",
      "eq_lube_grease","eq_coat_raw","eq_bal_none","eq_stab_none","eq_acc_none"])
}
fn default_audio() -> Value {
    serde_json::json!({"muted":false,"masterVolume":0.72,"bearingVolume":0.78,"ambienceVolume":0.35,"quality":"high"})
}
fn default_graphics() -> Value {
    serde_json::json!({"preset":"HIGH","powerSavingMode":false,"resolutionScale":1.0,"shadowsEnabled":true,
      "postProcessingEnabled":true,"bloomEnabled":true,"motionBlurEnabled":false,"installCutsceneEnabled":true,
      "adaptiveQuality":false,"cameraPreset":"studio","modelQuality":"realistic"})
}
fn default_stats() -> Value {
    serde_json::json!({"totalSpins":0,"totalRevolutions":0,"fractionalRevolutions":0,"totalSpinTimeSec":0,
      "longestSpinSec":0,"peakRpmEver":0,"lifetimeSpinPoints":0,"lifetimeResearchData":0,
      "lifetimeMaterials":0,"bestStabilityAtHighRpm":0,"totalMaintenanceCount":0,"spinHistory":[]})
}
fn number_as_f64(value: &Value) -> Option<f64> {
    value.as_f64().or_else(|| {
        if value.is_number() { value.to_string().parse::<f64>().ok() } else { None }
    })
}
fn safe_num(v: Option<&Value>, fallback: f64) -> f64 {
    v.and_then(number_as_f64).filter(|n| n.is_finite() && *n >= 0.0).unwrap_or(fallback)
}
fn string_or(v: Option<&Value>, fallback: &str) -> String {
    v.and_then(Value::as_str).unwrap_or(fallback).to_owned()
}
fn filtered_strings(v: Option<&Value>) -> Vec<Value> {
    v.and_then(Value::as_array).map(|a| a.iter().filter(|x| x.is_string()).cloned().collect()).unwrap_or_default()
}
fn object_or_empty(v: Option<&Value>) -> Value {
    v.filter(|x| x.is_object()).cloned().unwrap_or_else(|| Value::Object(Map::new()))
}
fn merge_defaults(defaults: Value, supplied: Option<&Value>) -> Value {
    let mut result = defaults.as_object().cloned().unwrap_or_default();
    if let Some(input) = supplied.and_then(Value::as_object) {
        for (key, value) in input { result.insert(key.clone(), value.clone()); }
    }
    Value::Object(result)
}
fn array_slice(v: Option<&Value>, limit: usize) -> Value {
    Value::Array(v.and_then(Value::as_array).map(|a| a.iter().take(limit).cloned().collect()).unwrap_or_default())
}
fn js_object_keys_in_order(object: &Map<String, Value>) -> Vec<String> {
    let mut indexes: Vec<(u32, String)> = Vec::new();
    let mut rest = Vec::new();
    for key in object.keys() {
        let index = key.parse::<u32>().ok().filter(|n| *n != u32::MAX && n.to_string() == *key);
        if let Some(i) = index { indexes.push((i, key.clone())); } else { rest.push(key.clone()); }
    }
    indexes.sort_by_key(|(i, _)| *i);
    indexes.into_iter().map(|(_, k)| k).chain(rest).collect()
}
fn add_tier_ids(target: &mut Vec<Value>, upgrades: &Value) {
    if let Some(object) = upgrades.as_object() {
        for key in js_object_keys_in_order(object) {
            if object.get(&key).and_then(number_as_f64).map(|n| n > 0.0).unwrap_or(false) {
                let id = Value::String(key);
                if !target.contains(&id) { target.push(id); }
            }
        }
    }
}


fn hex4(chars: &[char]) -> Option<u16> {
    if chars.len() != 4 { return None; }
    let mut value = 0u16;
    for ch in chars {
        value = value.checked_mul(16)?;
        value = value.checked_add(ch.to_digit(16)? as u16)?;
    }
    Some(value)
}

// Rust strings cannot contain isolated UTF-16 surrogates. Preserve them as
// explicit internal markers and restore their JSON escape at the JS boundary.
fn protect_unpaired_surrogates(input: &str) -> String {
    let chars: Vec<char> = input.chars().collect();
    let mut out = String::with_capacity(input.len());
    let mut i = 0usize;
    let mut in_string = false;
    const MARKER_PREFIX: &str = "__SPINNER_UTF16_UNIT_";
    let marker_chars: Vec<char> = MARKER_PREFIX.chars().collect();
    while i < chars.len() {
        if in_string && chars[i..].starts_with(&marker_chars) {
            out.extend(marker_chars.iter());
            out.extend(marker_chars.iter());
            i += marker_chars.len();
            continue;
        }
        if in_string && chars[i] == '\\' {
            if i + 5 < chars.len() && chars[i + 1] == 'u' {
                if let Some(unit) = hex4(&chars[i + 2..i + 6]) {
                    if (0xD800..=0xDBFF).contains(&unit) {
                        if i + 11 < chars.len() && chars[i + 6] == '\\' && chars[i + 7] == 'u' {
                            if let Some(low) = hex4(&chars[i + 8..i + 12]) {
                                if (0xDC00..=0xDFFF).contains(&low) {
                                    out.extend(chars[i..i + 12].iter());
                                    i += 12;
                                    continue;
                                }
                            }
                        }
                        out.push_str(&format!("__SPINNER_UTF16_UNIT_{unit:04X}__"));
                        i += 6;
                        continue;
                    }
                    if (0xDC00..=0xDFFF).contains(&unit) {
                        out.push_str(&format!("__SPINNER_UTF16_UNIT_{unit:04X}__"));
                        i += 6;
                        continue;
                    }
                    out.extend(chars[i..i + 6].iter());
                    i += 6;
                    continue;
                }
            }
            out.push(chars[i]);
            if i + 1 < chars.len() { out.push(chars[i + 1]); }
            i += 2;
            continue;
        }
        if chars[i] == '"' { in_string = !in_string; }
        out.push(chars[i]);
        i += 1;
    }
    out
}

fn json_string_for_js(value: &str) -> String {
    let escaped = serde_json::to_string(value).expect("string JSON serialization");
    const PREFIX: &str = "__SPINNER_UTF16_UNIT_";
    let mut out = String::with_capacity(escaped.len());
    let mut cursor = 0usize;
    while let Some(relative) = escaped[cursor..].find(PREFIX) {
        let start = cursor + relative;
        let code_start = start + PREFIX.len();
        if escaped[code_start..].starts_with(PREFIX) {
            out.push_str(&escaped[cursor..start]);
            out.push_str(PREFIX);
            cursor = code_start + PREFIX.len();
            continue;
        }
        if code_start + 6 <= escaped.len() && &escaped[code_start + 4..code_start + 6] == "__" {
            if let Ok(unit) = u16::from_str_radix(&escaped[code_start..code_start + 4], 16) {
                out.push_str(&escaped[cursor..start]);
                out.push_str(&format!("\\u{unit:04x}"));
                cursor = code_start + 6;
                continue;
            }
        }
        out.push_str(&escaped[cursor..start + PREFIX.len()]);
        cursor = start + PREFIX.len();
    }
    out.push_str(&escaped[cursor..]);
    out
}

fn js_number_to_string(value: f64) -> String {
    if !value.is_finite() { return "null".into(); }
    if value == 0.0 { return "0".into(); }
    let negative = value.is_sign_negative();
    let raw = format!("{:?}", value.abs());
    let (mantissa, exponent) = raw.split_once('e')
        .map(|(m, e)| (m, e.parse::<i32>().unwrap_or(0)))
        .unwrap_or((raw.as_str(), 0));
    let decimal_at = mantissa.find('.').unwrap_or(mantissa.len()) as i32;
    let mut digits: String = mantissa.chars().filter(|c| *c != '.').collect();
    while digits.len() > 1 && digits.ends_with('0') { digits.pop(); }
    let point = decimal_at + exponent;
    let scientific_exponent = point - 1;
    let body = if scientific_exponent >= -6 && scientific_exponent < 21 {
        if point <= 0 {
            format!("0.{}{}", "0".repeat((-point) as usize), digits)
        } else if point as usize >= digits.len() {
            format!("{}{}", digits, "0".repeat(point as usize - digits.len()))
        } else {
            format!("{}.{}", &digits[..point as usize], &digits[point as usize..])
        }
    } else {
        let fraction = if digits.len() > 1 { format!(".{}", &digits[1..]) } else { String::new() };
        let sign = if scientific_exponent >= 0 { "+" } else { "" };
        format!("{}{}e{}{}", &digits[..1], fraction, sign, scientific_exponent)
    };
    if negative { format!("-{body}") } else { body }
}

fn is_js_array_index(key: &str) -> Option<u32> {
    let value = key.parse::<u32>().ok()?;
    if value == u32::MAX || value.to_string() != key { return None; }
    Some(value)
}

fn write_js_json(value: &Value, out: &mut String, json_stringify: bool) {
    match value {
        Value::Null => out.push_str("null"),
        Value::Bool(v) => out.push_str(if *v { "true" } else { "false" }),
        Value::Number(v) => {
            let number = v.as_f64().or_else(|| v.to_string().parse::<f64>().ok()).unwrap_or(f64::NAN);
            if !json_stringify && !number.is_finite() { out.push_str(&v.to_string()); }
            else { out.push_str(&js_number_to_string(number)); }
        }
        Value::String(v) => out.push_str(&json_string_for_js(v)),
        Value::Array(items) => {
            out.push('[');
            for (index, item) in items.iter().enumerate() {
                if index > 0 { out.push(','); }
                write_js_json(item, out, json_stringify);
            }
            out.push(']');
        }
        Value::Object(items) => {
            out.push('{');
            let mut integer_keys: Vec<(u32, &String)> = Vec::new();
            let mut other_keys: Vec<&String> = Vec::new();
            for key in items.keys() {
                if let Some(index) = is_js_array_index(key) { integer_keys.push((index, key)); }
                else { other_keys.push(key); }
            }
            integer_keys.sort_by_key(|(index, _)| *index);
            let ordered = integer_keys.into_iter().map(|(_, key)| key).chain(other_keys);
            for (index, key) in ordered.enumerate() {
                if index > 0 { out.push(','); }
                out.push_str(&json_string_for_js(key));
                out.push(':');
                write_js_json(&items[key], out, json_stringify);
            }
            out.push('}');
        }
    }
}

/// Serialize normalized data while preserving JavaScript lone-surrogate
/// string values as legal JSON UTF-16 escape sequences.
pub fn encode_save_data_json(value: &SaveDataV1) -> String {
    let mut out = String::new();
    write_js_json(value, &mut out, false);
    out
}

fn js_stringify_value(value: &Value) -> String {
    let mut out = String::new();
    write_js_json(value, &mut out, true);
    out
}

/// Build the same timestamped JSON save envelope as TypeScript serializeSave.
pub fn encode_save_envelope(save: &SaveDataV1, now_ms: f64) -> Option<String> {
    let mut stamped = save.as_object()?.clone();
    stamped.insert("savedAt".into(), serde_json::json!(now_ms));
    let payload = Value::Object(stamped);
    let payload_json = js_stringify_value(&payload);
    let checksum = compute_save_checksum(&payload_json);

    let mut envelope = Map::new();
    envelope.insert("magic".into(), Value::String("INFINITE_SPIN_SAVE".into()));
    envelope.insert("version".into(), serde_json::json!(1));
    envelope.insert("checksum".into(), Value::String(checksum));
    envelope.insert("payload".into(), payload);
    Some(js_stringify_value(&Value::Object(envelope)))
}

/// FNV-1a over JavaScript UTF-16 code units (String.charCodeAt semantics).
pub fn compute_save_checksum(json: &str) -> String {
    let mut hash: u32 = 0x811c9dc5;
    for unit in json.encode_utf16() {
        hash ^= unit as u32;
        hash = hash.wrapping_mul(0x01000193);
    }
    format!("{hash:08x}")
}

/// Parse JSON and serialize it with JavaScript JSON.stringify-compatible
/// property ordering, number formatting, and lone-surrogate preservation.
pub fn canonicalize_save_json(json: &str) -> Result<String, SaveDecodeError> {
    let protected = protect_unpaired_surrogates(json);
    let value: Value = serde_json::from_str(&protected)
        .map_err(|e| SaveDecodeError::InvalidJson(e.to_string()))?;
    Ok(js_stringify_value(&value))
}

fn js_truthy(value: &Value) -> bool {
    match value {
        Value::Null => false,
        Value::Bool(v) => *v,
        Value::Number(v) => v.as_f64().or_else(|| v.to_string().parse::<f64>().ok())
            .map(|n| n != 0.0 && !n.is_nan()).unwrap_or(false),
        Value::String(v) => !v.is_empty(),
        Value::Array(_) | Value::Object(_) => true,
    }
}

/// Decode a legacy V1 payload or a checksummed save envelope. The host supplies
/// its current timestamp for TypeScript-compatible savedAt fallback behavior.
pub fn decode_save_payload(json: &str, now_ms: f64) -> Result<SaveDataV1, SaveDecodeError> {
    let protected = protect_unpaired_surrogates(json);
    let root: Value = serde_json::from_str(&protected).map_err(|e| SaveDecodeError::InvalidJson(e.to_string()))?;
    let is_envelope = root.get("magic").and_then(Value::as_str) == Some("INFINITE_SPIN_SAVE")
        && root.get("payload").map(js_truthy).unwrap_or(false);
    let payload = if is_envelope {
        let payload = root.get("payload").expect("checked payload");
        let expected = compute_save_checksum(&js_stringify_value(payload));
        if root.get("checksum").and_then(Value::as_str) != Some(expected.as_str()) {
            return Err(SaveDecodeError::ChecksumMismatch);
        }
        payload
    } else { &root };

    let version = payload.get("version").and_then(number_as_f64);
    if version != Some(1.0) {
        return Err(SaveDecodeError::UnsupportedVersion(version.filter(|n| *n >= 0.0 && *n <= u64::MAX as f64).map(|n| n as u64).unwrap_or(0)));
    }
    if !payload.get("currencies").map(|v| v.is_object() || v.is_array()).unwrap_or(false) {
        return Err(SaveDecodeError::MissingCurrencies);
    }

    let stats_input = payload.get("stats").filter(|v| v.is_object());
    let stats = if let Some(input) = stats_input {
        let mut result = default_stats().as_object().cloned().unwrap();
        for key in ["totalSpins","totalRevolutions","totalSpinTimeSec","longestSpinSec","peakRpmEver",
            "lifetimeSpinPoints","lifetimeResearchData","lifetimeMaterials","bestStabilityAtHighRpm","totalMaintenanceCount"] {
            result.insert(key.into(), serde_json::json!(safe_num(input.get(key), 0.0)));
        }
        let fractional = input.get("fractionalRevolutions").and_then(number_as_f64)
            .filter(|n| n.is_finite()).unwrap_or(0.0).clamp(-0.999999, 0.999999);
        result.insert("fractionalRevolutions".into(), serde_json::json!(fractional));
        result.insert("spinHistory".into(), array_slice(input.get("spinHistory"), 40));
        Value::Object(result)
    } else { default_stats() };

    let revolutions_fallback = stats.get("totalRevolutions").and_then(Value::as_f64).unwrap_or(0.0).floor().max(0.0);
    let currencies_input = payload.get("currencies").and_then(Value::as_object);
    let mut currencies = Map::new();
    for key in ["spinPoints","researchData","materials","revolutions","prestigeTokens"] {
        let fallback = if key == "revolutions" { revolutions_fallback } else { 0.0 };
        currencies.insert(key.into(), serde_json::json!(safe_num(currencies_input.and_then(|m| m.get(key)), fallback)));
    }

    let bearing_upgrades = object_or_empty(payload.get("bearingUpgrades"));
    let body_upgrades = object_or_empty(payload.get("bodyUpgrades"));
    let mut tier_ids = Vec::new();
    if let Some(items) = payload.get("unlockedTierIds").and_then(Value::as_array) {
        for item in items.iter().filter(|x| x.is_string()) {
            if !tier_ids.contains(item) { tier_ids.push(item.clone()); }
        }
    }
    add_tier_ids(&mut tier_ids, &bearing_upgrades);
    add_tier_ids(&mut tier_ids, &body_upgrades);

    let unlocked_tunings = match payload.get("unlockedTunings").and_then(Value::as_array) {
        Some(items) if !items.is_empty() => {
            let mut out = vec![Value::String("tune_balanced".into())];
            for item in items.iter().filter(|x| x.is_string()) { if !out.contains(item) { out.push(item.clone()); } }
            Value::Array(out)
        }
        _ => serde_json::json!(["tune_balanced"]),
    };
    let active_tuning = payload.get("activeTuningId").and_then(Value::as_str).filter(|s| !s.is_empty()).unwrap_or("tune_balanced");
    let unlocked_materials = match payload.get("unlockedMaterials").and_then(Value::as_array) {
        Some(items) if !items.is_empty() => Value::Array(items.iter().filter(|x| x.is_string()).cloned().collect()),
        _ => serde_json::json!(["plastic_abs"]),
    };
    let unlocked_equipment = match payload.get("unlockedEquipment").and_then(Value::as_array) {
        Some(items) if !items.is_empty() => Value::Array(items.iter().filter(|x| x.is_string()).cloned().collect()),
        _ => default_unlocked_equipment(),
    };
    let mut equipped = default_equipped().as_object().cloned().unwrap();
    if let Some(input) = payload.get("equipped").and_then(Value::as_object) {
        for (key, value) in input { equipped.insert(key.clone(), value.clone()); }
    }

    let mut result = Map::new();
    result.insert("version".into(), serde_json::json!(1));
    result.insert("savedAt".into(), serde_json::json!(safe_num(payload.get("savedAt"), now_ms)));
    result.insert("currencies".into(), Value::Object(currencies));
    result.insert("bearingUpgrades".into(), bearing_upgrades);
    result.insert("bodyUpgrades".into(), body_upgrades);
    result.insert("unlockedTierIds".into(), Value::Array(tier_ids));
    result.insert("calibrationLevels".into(), object_or_empty(payload.get("calibrationLevels")));
    result.insert("unlockedTunings".into(), unlocked_tunings);
    result.insert("activeTuningId".into(), Value::String(active_tuning.into()));
    result.insert("unlockedMaterials".into(), unlocked_materials);
    result.insert("selectedMaterialId".into(), Value::String(string_or(payload.get("selectedMaterialId"), "plastic_abs")));
    result.insert("unlockedEquipment".into(), unlocked_equipment);
    result.insert("equipmentLevels".into(), object_or_empty(payload.get("equipmentLevels")));
    result.insert("equipped".into(), Value::Object(equipped));
    result.insert("evolutions".into(), object_or_empty(payload.get("evolutions")));
    result.insert("evolutionHistory".into(), array_slice(payload.get("evolutionHistory"), 120));
    result.insert("research".into(), Value::Array(filtered_strings(payload.get("research"))));
    result.insert("prestigeCount".into(), serde_json::json!(safe_num(payload.get("prestigeCount"), 0.0)));
    result.insert("prestigeTier".into(), serde_json::json!(safe_num(payload.get("prestigeTier"), 0.0)));
    result.insert("prestigeUpgrades".into(), object_or_empty(payload.get("prestigeUpgrades")));
    result.insert("completedChallenges".into(), Value::Array(filtered_strings(payload.get("completedChallenges"))));
    result.insert("claimedMilestones".into(), Value::Array(filtered_strings(payload.get("claimedMilestones"))));
    result.insert("bearingCondition".into(), serde_json::json!(safe_num(payload.get("bearingCondition"), 82.0).clamp(12.0,100.0)));
    result.insert("mechanicalCondition".into(), serde_json::json!(safe_num(payload.get("mechanicalCondition"), 88.0).clamp(20.0,100.0)));
    result.insert("stats".into(), stats);
    result.insert("audio".into(), merge_defaults(default_audio(), payload.get("audio")));
    let mut graphics = merge_defaults(default_graphics(), payload.get("graphics"));
    if let Some(object) = graphics.as_object_mut() {
        if !object.get("bloomEnabled").map(Value::is_boolean).unwrap_or(false) {
            object.insert("bloomEnabled".into(), Value::Bool(true));
        }
    }
    result.insert("graphics".into(), graphics);
    result.insert("activeTechnique".into(), Value::String(string_or(payload.get("activeTechnique"), "precision")));
    Ok(Value::Object(result))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn decode(json: &str) -> Result<SaveDataV1, SaveDecodeError> { decode_save_payload(json, 0.0) }
    #[test]
    fn host_timestamp_and_defaults() {
        let s = decode_save_payload(r#"{"version":1,"currencies":{}}"#, 1700000000000.0).unwrap();
        assert_eq!(s["savedAt"], 1700000000000.0);
        assert_eq!(s["mechanicalCondition"], 88.0);
        assert_eq!(s["audio"]["masterVolume"], 0.72);
        assert_eq!(s["graphics"]["modelQuality"], "realistic");
    }
    #[test]
    fn malformed_optional_fields_are_repaired() {
        let s = decode(r#"{"version":1,"savedAt":5,"currencies":[],"research":["a",1,null],
          "bearingUpgrades":null,"equipped":{"bearing":5},"evolutionHistory":[{"id":"a"}],
          "stats":{"totalSpins":"3","spinHistory":[{"timestamp":1}]},"audio":null,
          "graphics":{"bloomEnabled":"no","customSetting":7}}"#).unwrap();
        assert_eq!(s["research"], serde_json::json!(["a"]));
        assert_eq!(s["bearingUpgrades"], serde_json::json!({}));
        assert_eq!(s["equipped"]["bearing"], 5);
        assert_eq!(s["evolutionHistory"][0]["id"], "a");
        assert_eq!(s["stats"]["totalSpins"].as_f64(), Some(0.0));
        assert_eq!(s["stats"]["spinHistory"][0]["timestamp"], 1);
        assert_eq!(s["graphics"]["bloomEnabled"], true);
        assert_eq!(s["graphics"]["customSetting"], 7);
    }
    #[test]
    fn preserves_settings_and_history_extras() {
        let s = decode(r#"{"version":1,"savedAt":5,"currencies":{},
          "audio":{"customAudioFlag":true},"graphics":{"customGraphicsFlag":"x"},
          "evolutionHistory":[{"id":"a","custom":3}],"stats":{"spinHistory":[{"timestamp":1,"custom":4}]}}"#).unwrap();
        assert_eq!(s["audio"]["customAudioFlag"], true);
        assert_eq!(s["graphics"]["customGraphicsFlag"], "x");
        assert_eq!(s["evolutionHistory"][0]["custom"], 3);
        assert_eq!(s["stats"]["spinHistory"][0]["custom"], 4);
    }
    #[test]
    fn tier_ids_are_deduplicated_and_ordered() {
        let s = decode(r#"{"version":1,"savedAt":5,"currencies":{},
          "unlockedTierIds":["a","a"],"bearingUpgrades":{"z":1,"a":1}}"#).unwrap();
        assert_eq!(s["unlockedTierIds"], serde_json::json!(["a","z"]));
    }
    #[test]
    fn version_and_currency_validation_matches_js_shapes() {
        assert!(decode(r#"{"version":1.0,"savedAt":5,"currencies":[]}"#).is_ok());
        assert_eq!(decode(r#"{"version":2,"currencies":{}}"#).unwrap_err(), SaveDecodeError::UnsupportedVersion(2));
        assert_eq!(decode(r#"{"version":1}"#).unwrap_err(), SaveDecodeError::MissingCurrencies);
    }
    #[test]
    fn safe_bounds_match_typescript() {
        let s = decode(r#"{"version":1,"savedAt":1234,"currencies":{},"bearingCondition":120,
          "mechanicalCondition":-5,"stats":{"fractionalRevolutions":4.5}}"#).unwrap();
        assert_eq!(s["bearingCondition"], 100.0);
        assert_eq!(s["mechanicalCondition"], 88.0);
        assert_eq!(s["stats"]["fractionalRevolutions"], 0.999999);
    }
}
