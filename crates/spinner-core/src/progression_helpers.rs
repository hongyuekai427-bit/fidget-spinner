//! Save mutations shared by the browser and native hosts for category unlocks
//! and best-loadout selection. All catalog metadata comes from the canonical
//! TypeScript catalog exporter; no item definitions are duplicated here.

use crate::effective_stats::EffectiveStatsCatalog;
use serde_json::{json, Map, Value};

#[derive(Debug, Clone, PartialEq)]
pub struct UnlockCategoryResult {
    pub unlocked_count: usize,
    pub label: &'static str,
}

#[derive(Debug, Clone, PartialEq)]
pub struct EquipBestResult {
    pub changed_count: usize,
    pub equipment_changed: usize,
    pub material_changed: bool,
    pub top_name: Option<String>,
    pub top_equipment_slot: Option<String>,
}

fn ensure_object<'a>(value: &'a mut Value, key: &str) -> &'a mut Map<String, Value> {
    let root = value.as_object_mut().expect("save must be a JSON object");
    if !root.get(key).map(Value::is_object).unwrap_or(false) {
        root.insert(key.to_owned(), Value::Object(Map::new()));
    }
    root.get_mut(key).and_then(Value::as_object_mut).expect("object inserted")
}

fn ensure_array<'a>(value: &'a mut Value, key: &str) -> &'a mut Vec<Value> {
    let root = value.as_object_mut().expect("save must be a JSON object");
    if !root.get(key).map(Value::is_array).unwrap_or(false) {
        root.insert(key.to_owned(), Value::Array(Vec::new()));
    }
    root.get_mut(key).and_then(Value::as_array_mut).expect("array inserted")
}

fn dedupe_preserving_order(items: &mut Vec<Value>) {
    let mut seen = Vec::with_capacity(items.len());
    items.retain(|value| {
        if seen.contains(value) { false } else { seen.push(value.clone()); true }
    });
}

fn insert_unique(items: &mut Vec<Value>, id: &str) -> bool {
    let value = Value::String(id.to_owned());
    if items.contains(&value) { false } else { items.push(value); true }
}

fn map_level_is_below_one(map: &Map<String, Value>, id: &str) -> bool {
    map.get(id).and_then(Value::as_f64).unwrap_or(0.0) < 1.0
}

/// Mirrors TypeScript unlockCategoryContent. The host supplies Date.now()-
/// compatible milliseconds so evolution history remains deterministic in tests.
pub fn unlock_category_content(
    save: &mut Value,
    catalog: &EffectiveStatsCatalog,
    category: &str,
    now_ms: f64,
) -> Result<UnlockCategoryResult, String> {
    if !save.is_object() { return Err("Save must be a JSON object".into()); }
    let mut unlocked_count = 0usize;
    let label = match category {
        "bearings" => {
            let mut tier_ids = save.get("unlockedTierIds").and_then(Value::as_array).cloned().unwrap_or_default();
            dedupe_preserving_order(&mut tier_ids);
            let mut upgrades = save.get("bearingUpgrades").and_then(Value::as_object).cloned().unwrap_or_default();
            for id in &catalog.bearing_upgrade_ids {
                if insert_unique(&mut tier_ids, id) { unlocked_count += 1; }
                if map_level_is_below_one(&upgrades, id) {
                    upgrades.insert(id.clone(), json!(1));
                    unlocked_count += 1;
                }
            }
            save.as_object_mut().unwrap().insert("unlockedTierIds".into(), Value::Array(tier_ids));
            save.as_object_mut().unwrap().insert("bearingUpgrades".into(), Value::Object(upgrades));
            "Bearings"
        }
        "body" => {
            let mut tier_ids = save.get("unlockedTierIds").and_then(Value::as_array).cloned().unwrap_or_default();
            let mut upgrades = save.get("bodyUpgrades").and_then(Value::as_object).cloned().unwrap_or_default();
            for id in &catalog.body_upgrade_ids {
                if insert_unique(&mut tier_ids, id) { unlocked_count += 1; }
                if map_level_is_below_one(&upgrades, id) {
                    upgrades.insert(id.clone(), json!(1));
                    unlocked_count += 1;
                }
            }
            save.as_object_mut().unwrap().insert("unlockedTierIds".into(), Value::Array(tier_ids));
            save.as_object_mut().unwrap().insert("bodyUpgrades".into(), Value::Object(upgrades));
            let materials = ensure_array(save, "unlockedMaterials");
            dedupe_preserving_order(materials);
            for material in &catalog.materials {
                if insert_unique(materials, &material.id) { unlocked_count += 1; }
            }
            "Body & Weights"
        }
        "equipment" => {
            let unlocked = ensure_array(save, "unlockedEquipment");
            dedupe_preserving_order(unlocked);
            for item in &catalog.equipment {
                if insert_unique(unlocked, &item.id) { unlocked_count += 1; }
            }
            "Equipment"
        }
        "evolution" => {
            let evolutions = ensure_object(save, "evolutions");
            let mut acquired = Vec::new();
            for item in &catalog.evolutions {
                if map_level_is_below_one(evolutions, &item.id) {
                    evolutions.insert(item.id.clone(), json!(1));
                    acquired.push(item.id.clone());
                    unlocked_count += 1;
                }
            }
            let history = ensure_array(save, "evolutionHistory");
            for id in acquired {
                history.insert(0, json!({"id":id,"stage":1,"timestamp":now_ms}));
            }
            "Evolution"
        }
        "engineering" => {
            if !save.get("unlockedTunings").map(Value::is_array).unwrap_or(false) {
                save.as_object_mut().unwrap().insert("unlockedTunings".into(), json!(["tune_balanced"]));
            }
            let tunings = ensure_array(save, "unlockedTunings");
            dedupe_preserving_order(tunings);
            for item in &catalog.tunings {
                if insert_unique(tunings, &item.id) { unlocked_count += 1; }
            }
            let calibration = ensure_object(save, "calibrationLevels");
            for item in &catalog.calibrations {
                if map_level_is_below_one(calibration, &item.id) {
                    calibration.insert(item.id.clone(), json!(1));
                    unlocked_count += 1;
                }
            }
            "Engineering"
        }
        _ => return Err(format!("Unknown unlock category: {category}")),
    };
    Ok(UnlockCategoryResult { unlocked_count, label })
}

fn equipment_better(
    candidate: &crate::effective_stats::EquipmentCatalogItem,
    current: &crate::effective_stats::EquipmentCatalogItem,
    levels: &Map<String, Value>,
) -> bool {
    let candidate_level = levels.get(&candidate.id).and_then(Value::as_f64).unwrap_or(0.0);
    let current_level = levels.get(&current.id).and_then(Value::as_f64).unwrap_or(0.0);
    candidate.quality > current.quality
        || (candidate.quality == current.quality && candidate_level > current_level)
        || (candidate.quality == current.quality && candidate_level == current_level
            && candidate.unlock_cost > current.unlock_cost)
}

/// Mirrors equipBestLoadout's slot-by-slot quality/level/cost ordering. The
/// existing tuning selection is intentionally untouched.
pub fn equip_best_loadout(
    save: &mut Value,
    catalog: &EffectiveStatsCatalog,
) -> Result<EquipBestResult, String> {
    if !save.is_object() { return Err("Save must be a JSON object".into()); }
    let unlocked: Vec<String> = save.get("unlockedEquipment").and_then(Value::as_array)
        .into_iter().flatten().filter_map(Value::as_str).map(str::to_owned).collect();
    let levels = save.get("equipmentLevels").and_then(Value::as_object).cloned().unwrap_or_default();
    let mut equipped = save.get("equipped").and_then(Value::as_object).cloned().unwrap_or_default();
    let mut equipment_changed = 0usize;
    let mut top_quality = -1.0f64;
    let mut top_name = None;
    let mut top_slot = None;

    let slots = ["bearing", "body", "armWeights", "centerHub", "outerWeights",
        "lubricant", "coating", "balanceSystem", "stabilizer", "accessory"];
    for slot in slots {
        let current_id = equipped.get(slot).and_then(Value::as_str).unwrap_or("");
        let mut best = catalog.equipment.iter()
            .find(|item| item.slot == slot && item.id == current_id && unlocked.iter().any(|id| id == &item.id));
        for item in catalog.equipment.iter().filter(|item| item.slot == slot && unlocked.iter().any(|id| id == &item.id)) {
            if best.map(|current| equipment_better(item, current, &levels)).unwrap_or(true) {
                best = Some(item);
            }
        }
        if let Some(best) = best {
            if current_id != best.id {
                equipped.insert(slot.to_owned(), json!(best.id));
                equipment_changed += 1;
                if best.quality > top_quality {
                    top_quality = best.quality;
                    top_name = Some(best.name.clone());
                    top_slot = Some(slot.to_owned());
                }
            }
        }
    }
    save.as_object_mut().unwrap().insert("equipped".into(), Value::Object(equipped));

    let unlocked_materials: Vec<String> = save.get("unlockedMaterials").and_then(Value::as_array)
        .into_iter().flatten().filter_map(Value::as_str).map(str::to_owned).collect();
    let selected_id = save.get("selectedMaterialId").and_then(Value::as_str).unwrap_or("");
    let mut best_material = catalog.materials.iter()
        .find(|item| item.id == selected_id && unlocked_materials.iter().any(|id| id == &item.id));
    for item in catalog.materials.iter().filter(|item| unlocked_materials.iter().any(|id| id == &item.id)) {
        if best_material.map(|current| item.tier > current.tier
            || (item.tier == current.tier && item.unlock_cost > current.unlock_cost)).unwrap_or(true) {
            best_material = Some(item);
        }
    }
    let material_changed = best_material.map(|item| item.id != selected_id).unwrap_or(false);
    if material_changed {
        let material = best_material.expect("changed material exists");
        save.as_object_mut().unwrap().insert("selectedMaterialId".into(), json!(material.id));
        if top_name.is_none() { top_name = Some(material.name.clone()); }
    }
    Ok(EquipBestResult {
        changed_count: equipment_changed + usize::from(material_changed),
        equipment_changed,
        material_changed,
        top_name,
        top_equipment_slot: top_slot,
    })
}

/// Mirrors unlockAllContent: unlocks all five categories, all research nodes,
/// and raises prestigeTier to at least the sandbox threshold of 2.
pub fn unlock_all_content(
    save: &mut Value,
    catalog: &EffectiveStatsCatalog,
    now_ms: f64,
) -> Result<(), String> {
    for category in ["bearings", "body", "equipment", "evolution", "engineering"] {
        unlock_category_content(save, catalog, category, now_ms)?;
    }
    let research = ensure_array(save, "research");
    dedupe_preserving_order(research);
    for item in &catalog.research { insert_unique(research, &item.id); }
    let root = save.as_object_mut().expect("save must be a JSON object");
    let current_tier = root.get("prestigeTier").and_then(Value::as_f64).unwrap_or(0.0);
    if current_tier < 2.0 { root.insert("prestigeTier".into(), json!(2)); }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::effective_stats::{CalibrationCatalogItem, EquipmentCatalogItem, EvolutionCatalogItem, MaterialStats, ResearchCatalogItem, TuningCatalogItem};

    fn catalog() -> EffectiveStatsCatalog {
        EffectiveStatsCatalog {
            materials: vec![
                MaterialStats { id:"m1".into(), name:"Base".into(), tier:1, unlock_cost:0.0, ..Default::default() },
                MaterialStats { id:"m2".into(), name:"Advanced".into(), tier:2, unlock_cost:20.0, ..Default::default() },
            ],
            bearing_upgrade_ids: vec!["br_a".into(),"br_b".into()],
            body_upgrade_ids: vec!["body_a".into()],
            equipment: vec![
                EquipmentCatalogItem { id:"e_old".into(), slot:"bearing".into(), name:"Old".into(), quality:10.0, unlock_cost:0.0, ..Default::default() },
                EquipmentCatalogItem { id:"e_best".into(), slot:"bearing".into(), name:"Best".into(), quality:20.0, unlock_cost:50.0, ..Default::default() },
            ],
            evolutions: vec![EvolutionCatalogItem { id:"evo_a".into(), ..Default::default() }],
            calibrations: vec![CalibrationCatalogItem { id:"cal_a".into(), ..Default::default() }],
            tunings: vec![TuningCatalogItem { id:"tune_balanced".into(), ..Default::default() }, TuningCatalogItem { id:"tune_x".into(), ..Default::default() }],
            research: vec![ResearchCatalogItem { id:"research_a".into(), ..Default::default() }],
            ..Default::default()
        }
    }

    #[test]
    fn unlock_category_adds_only_missing_content_and_sets_levels_to_one() {
        let c = catalog();
        let mut save = json!({"unlockedTierIds":["br_a"],"bearingUpgrades":{"br_a":3}});
        let result = unlock_category_content(&mut save, &c, "bearings", 123.0).unwrap();
        assert_eq!(result.label, "Bearings");
        assert_eq!(result.unlocked_count, 2);
        assert_eq!(save["unlockedTierIds"], json!(["br_a","br_b"]));
        assert_eq!(save["bearingUpgrades"]["br_a"], 3);
        assert_eq!(save["bearingUpgrades"]["br_b"], 1);
    }

    #[test]
    fn evolution_unlock_prepends_history_with_host_timestamp() {
        let c = catalog();
        let mut save = json!({"evolutions":{},"evolutionHistory":[{"id":"prior"}]});
        let result = unlock_category_content(&mut save, &c, "evolution", 456.0).unwrap();
        assert_eq!(result.unlocked_count, 1);
        assert_eq!(save["evolutionHistory"][0], json!({"id":"evo_a","stage":1,"timestamp":456.0}));
        assert_eq!(save["evolutionHistory"][1]["id"], "prior");
    }

    #[test]
    fn unlock_all_content_includes_research_and_minimum_prestige_tier() {
        let c = catalog();
        let mut save = json!({
            "unlockedTierIds":[],"bearingUpgrades":{},"bodyUpgrades":{},
            "unlockedMaterials":["m1"],"unlockedEquipment":[],
            "evolutions":{},"evolutionHistory":[],"unlockedTunings":["tune_balanced"],
            "calibrationLevels":{},"research":["keep_research","keep_research"],
            "prestigeTier":1
        });
        unlock_all_content(&mut save, &c, 789.0).unwrap();
        assert_eq!(save["research"], json!(["keep_research","research_a"]));
        assert_eq!(save["prestigeTier"], 2);
        assert_eq!(save["bearingUpgrades"]["br_a"], 1);
        assert_eq!(save["bodyUpgrades"]["body_a"], 1);
        assert_eq!(save["unlockedEquipment"], json!(["e_old","e_best"]));
        assert_eq!(save["evolutions"]["evo_a"], 1);
        assert_eq!(save["calibrationLevels"]["cal_a"], 1);
    }

    #[test]
    fn equip_best_selects_highest_quality_and_material_without_changing_tuning() {
        let c = catalog();
        let mut save = json!({
            "unlockedEquipment":["e_old","e_best"],"equipmentLevels":{},
            "equipped":{"bearing":"e_old"},"unlockedMaterials":["m1","m2"],
            "selectedMaterialId":"m1","activeTuningId":"tune_x"
        });
        let result = equip_best_loadout(&mut save, &c).unwrap();
        assert_eq!(result.equipment_changed, 1);
        assert!(result.material_changed);
        assert_eq!(save["equipped"]["bearing"], "e_best");
        assert_eq!(save["selectedMaterialId"], "m2");
        assert_eq!(save["activeTuningId"], "tune_x");
    }
}
