//! Category-scoped unlock helpers mirrored from src/game/physics.ts.
//!
//! The host supplies the canonical game catalog so this module does not fork
//! TypeScript content IDs or silently drift when content is added.

use serde_json::{json, Map, Value};

fn string_ids(value: Option<&Value>) -> Vec<String> {
    value.and_then(Value::as_array)
        .map(|items| items.iter().filter_map(Value::as_str).map(str::to_owned).collect())
        .unwrap_or_default()
}

fn catalog_map_ids(catalog: &Value, key: &str, ordered_key: &str) -> Result<Vec<String>, String> {
    if let Some(items) = catalog.get(ordered_key).and_then(Value::as_array) {
        return Ok(items.iter().filter_map(Value::as_str).map(str::to_owned).collect());
    }
    catalog.get(key).and_then(Value::as_object)
        .map(|items| items.keys().cloned().collect())
        .ok_or_else(|| format!("Missing {key} catalog map for unlockCategoryContent"))
}

fn catalog_array_ids(catalog: &Value, key: &str) -> Result<Vec<String>, String> {
    catalog.get(key).and_then(Value::as_array)
        .map(|items| items.iter().filter_map(|item| item.get("id").and_then(Value::as_str).map(str::to_owned)).collect())
        .ok_or_else(|| format!("Missing {key} catalog array for unlockCategoryContent"))
}

fn ensure_object<'a>(save: &'a mut Value, key: &str) -> Result<&'a mut Map<String, Value>, String> {
    let root = save.as_object_mut().ok_or_else(|| "Save must be a JSON object".to_owned())?;
    if !root.get(key).map(Value::is_object).unwrap_or(false) {
        root.insert(key.to_owned(), Value::Object(Map::new()));
    }
    Ok(root.get_mut(key).and_then(Value::as_object_mut).expect("object inserted"))
}

fn ensure_array<'a>(save: &'a mut Value, key: &str, default: Option<Value>) -> Result<&'a mut Vec<Value>, String> {
    let root = save.as_object_mut().ok_or_else(|| "Save must be a JSON object".to_owned())?;
    if !root.get(key).map(Value::is_array).unwrap_or(false) {
        root.insert(key.to_owned(), default.unwrap_or_else(|| Value::Array(Vec::new())));
    }
    Ok(root.get_mut(key).and_then(Value::as_array_mut).expect("array inserted"))
}

fn append_unique_ids(target: &mut Vec<Value>, ids: &[String]) -> usize {
    let mut unique = Vec::with_capacity(target.len());
    for value in target.drain(..) {
        // JSON save arrays are string-ID sets. Preserve non-string values rather
        // than imposing JSON structural equality where JavaScript Set uses identity.
        if !value.is_string() || !unique.contains(&value) {
            unique.push(value);
        }
    }
    *target = unique;

    let mut added = 0;
    for id in ids {
        let value = Value::String(id.clone());
        if !target.contains(&value) {
            target.push(value);
            added += 1;
        }
    }
    added
}

fn js_number(value: Option<&Value>) -> f64 {
    match value {
        None | Some(Value::Null) => 0.0,
        Some(Value::Number(n)) => n.as_f64().unwrap_or(f64::NAN),
        Some(Value::String(s)) => s.trim().parse::<f64>().unwrap_or(f64::NAN),
        Some(Value::Bool(true)) => 1.0,
        Some(Value::Bool(false)) => 0.0,
        Some(Value::Array(_)) | Some(Value::Object(_)) => f64::NAN,
    }
}

/// Apply one Upgrades-category unlock operation. The save is mutated in place,
/// matching the existing TypeScript helper's state changes and count semantics.
pub fn unlock_category_content(
    save: &mut Value,
    catalog: &Value,
    category: &str,
    now_ms: f64,
) -> Result<Value, String> {
    if !save.is_object() { return Err("Save must be a JSON object".to_owned()); }
    let mut unlocked_count = 0usize;
    let label;

    match category {
        "bearings" | "body" => {
            let key = if category == "bearings" { "bearingUpgrades" } else { "bodyUpgrades" };
            let ids = catalog_map_ids(catalog, key, if category == "bearings" { "bearingUpgradeIds" } else { "bodyUpgradeIds" })?;
            {
                let tiers = ensure_array(save, "unlockedTierIds", None)?;
                unlocked_count += append_unique_ids(tiers, &ids);
            }
            {
                let levels = ensure_object(save, key)?;
                for id in &ids {
                    let current = js_number(levels.get(id));
                    if current < 1.0 {
                        levels.insert(id.clone(), json!(1));
                        unlocked_count += 1;
                    }
                }
            }
            if category == "bearings" {
                label = "Bearings";
            } else {
                let materials = catalog_array_ids(catalog, "materials")?;
                let unlocked = ensure_array(save, "unlockedMaterials", None)?;
                unlocked_count += append_unique_ids(unlocked, &materials);
                label = "Body & Weights";
            }
        }
        "equipment" => {
            let ids = catalog_array_ids(catalog, "equipment")?;
            let unlocked = ensure_array(save, "unlockedEquipment", None)?;
            unlocked_count += append_unique_ids(unlocked, &ids);
            label = "Equipment";
        }
        "evolution" => {
            let ids = catalog_array_ids(catalog, "evolutions")?;
            {
                let levels = ensure_object(save, "evolutions")?;
                let mut newly_unlocked = Vec::new();
                for id in &ids {
                    if js_number(levels.get(id)) < 1.0 {
                        levels.insert(id.clone(), json!(1));
                        newly_unlocked.push(id.clone());
                    }
                }
                unlocked_count += newly_unlocked.len();
                if !newly_unlocked.is_empty() {
                    let history = ensure_array(save, "evolutionHistory", None)?;
                    for id in newly_unlocked.iter().rev() {
                        history.insert(0, json!({"id": id, "stage": 1, "timestamp": now_ms}));
                    }
                }
            }
            label = "Evolution";
        }
        "engineering" => {
            let ids = catalog_array_ids(catalog, "tunings")?;
            {
                let default = Some(json!(["tune_balanced"]));
                let unlocked = ensure_array(save, "unlockedTunings", default)?;
                unlocked_count += append_unique_ids(unlocked, &ids);
            }
            let ids = catalog_array_ids(catalog, "calibrations")?;
            {
                let levels = ensure_object(save, "calibrationLevels")?;
                for id in &ids {
                    if js_number(levels.get(id)) < 1.0 {
                        levels.insert(id.clone(), json!(1));
                        unlocked_count += 1;
                    }
                }
            }
            label = "Engineering";
        }
        _ => return Err(format!("Unknown unlock category: {category}")),
    }

    Ok(json!({ "unlockedCount": unlocked_count, "label": label }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bearings_unlocks_tier_ids_and_level_one_without_touching_other_categories() {
        let catalog = json!({"bearingUpgrades":{"br_a":{},"br_b":{}}});
        let mut save = json!({"unlockedTierIds":[],"bearingUpgrades":{},"bodyUpgrades":{"bd_keep":3},"unlockedEquipment":["keep"]});
        let result = unlock_category_content(&mut save, &catalog, "bearings", 100.0).unwrap();
        assert_eq!(result, json!({"unlockedCount":4,"label":"Bearings"}));
        assert_eq!(save["unlockedTierIds"], json!(["br_a","br_b"]));
        assert_eq!(save["bearingUpgrades"], json!({"br_a":1,"br_b":1}));
        assert_eq!(save["bodyUpgrades"]["bd_keep"], 3);
        assert_eq!(save["unlockedEquipment"], json!(["keep"]));
    }

    #[test]
    fn body_unlocks_body_nodes_and_all_materials() {
        let catalog = json!({"bodyUpgrades":{"bd_a":{}},"materials":[{"id":"mat_a"},{"id":"mat_b"}]});
        let mut save = json!({"unlockedTierIds":[],"bodyUpgrades":{},"unlockedMaterials":["mat_a"]});
        let result = unlock_category_content(&mut save, &catalog, "body", 0.0).unwrap();
        assert_eq!(result, json!({"unlockedCount":3,"label":"Body & Weights"}));
        assert_eq!(save["unlockedTierIds"], json!(["bd_a"]));
        assert_eq!(save["bodyUpgrades"]["bd_a"], 1);
        assert_eq!(save["unlockedMaterials"], json!(["mat_a","mat_b"]));
    }

    #[test]
    fn equipment_unlocks_only_catalog_items_and_is_idempotent() {
        let catalog = json!({"equipment":[{"id":"eq_a"},{"id":"eq_b"}]});
        let mut save = json!({"unlockedEquipment":["eq_a"]});
        let first = unlock_category_content(&mut save, &catalog, "equipment", 0.0).unwrap();
        let second = unlock_category_content(&mut save, &catalog, "equipment", 0.0).unwrap();
        assert_eq!(first, json!({"unlockedCount":1,"label":"Equipment"}));
        assert_eq!(second, json!({"unlockedCount":0,"label":"Equipment"}));
        assert_eq!(save["unlockedEquipment"], json!(["eq_a","eq_b"]));
    }

    #[test]
    fn evolution_unlocks_stage_one_and_prepends_history_in_catalog_order() {
        let catalog = json!({"evolutions":[{"id":"evo_a"},{"id":"evo_b"}]});
        let mut save = json!({"evolutions":{"evo_a":1},"evolutionHistory":[{"id":"old","stage":2,"timestamp":1}]});
        let result = unlock_category_content(&mut save, &catalog, "evolution", 123.0).unwrap();
        assert_eq!(result, json!({"unlockedCount":1,"label":"Evolution"}));
        assert_eq!(save["evolutions"]["evo_b"], 1);
        assert_eq!(save["evolutionHistory"][0], json!({"id":"evo_b","stage":1,"timestamp":123.0}));
        assert_eq!(save["evolutionHistory"][1]["id"], "old");
    }

    #[test]
    fn engineering_unlocks_tunings_and_calibration_level_one() {
        let catalog = json!({"tunings":[{"id":"tune_balanced"},{"id":"tune_x"}],"calibrations":[{"id":"cal_a"}]});
        let mut save = json!({"calibrationLevels":{}});
        let result = unlock_category_content(&mut save, &catalog, "engineering", 0.0).unwrap();
        assert_eq!(result, json!({"unlockedCount":2,"label":"Engineering"}));
        assert_eq!(save["unlockedTunings"], json!(["tune_balanced","tune_x"]));
        assert_eq!(save["calibrationLevels"]["cal_a"], 1);
    }

    #[test]
    fn invalid_category_is_rejected_without_mutating_save() {
        let mut save = json!({"keep":true});
        let before = save.clone();
        assert!(unlock_category_content(&mut save, &json!({}), "not-a-category", 0.0).is_err());
        assert_eq!(save, before);
    }
}
