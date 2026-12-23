//! Calibration and experimental-tuning purchase/selection rules.
use serde_json::{json, Number, Value};

fn number(value: &Value, key: &str) -> f64 {
    value.get(key).and_then(Value::as_f64).unwrap_or(0.0)
}
fn set_number(value: &mut Value, key: &str, next: f64) {
    if let (Some(object), Some(number)) = (value.as_object_mut(), Number::from_f64(next)) {
        object.insert(key.to_owned(), Value::Number(number));
    }
}
fn revolutions(save: &Value) -> f64 {
    save.get("currencies").and_then(|v| v.get("revolutions")).and_then(Value::as_f64).unwrap_or(0.0)
}
fn set_revolutions(save: &mut Value, next: f64) -> bool {
    if let Some(currencies) = save.get_mut("currencies") {
        set_number(currencies, "revolutions", next);
        true
    } else { false }
}

/// Mirrors Math.round(baseCostRev * costGrowth^currentLevel) for non-negative costs.
pub fn calibration_cost(base_cost_rev: f64, cost_growth: f64, current_level: f64) -> f64 {
    (base_cost_rev * cost_growth.powf(current_level)).round()
}

/// Apply one calibration level. Returns (purchased, cost, resulting level).
pub fn purchase_calibration(
    save: &mut Value, id: &str, base_cost_rev: f64, cost_growth: f64, max_level: f64,
) -> (bool, f64, f64) {
    let level = save.get("calibrationLevels").and_then(|v| v.get(id)).and_then(Value::as_f64).unwrap_or(0.0);
    let cost = calibration_cost(base_cost_rev, cost_growth, level);
    if level >= max_level || revolutions(save) < cost { return (false, cost, level); }
    if !set_revolutions(save, revolutions(save) - cost) { return (false, cost, level); }
    if !save.get("calibrationLevels").is_some_and(Value::is_object) {
        if let Some(object) = save.as_object_mut() { object.insert("calibrationLevels".into(), json!({})); }
    }
    if let Some(levels) = save.get_mut("calibrationLevels") {
        if let Some(object) = levels.as_object_mut() {
            object.insert(id.to_owned(), json!(level + 1.0));
        }
    }
    (true, cost, level + 1.0)
}

/// Unlocks and activates a tuning when its REV and research gates are satisfied.
pub fn unlock_tuning(save: &mut Value, id: &str, cost: f64, research_id: Option<&str>) -> (bool, f64) {
    if !save.get("unlockedTunings").is_some_and(Value::is_array) {
        if let Some(object) = save.as_object_mut() { object.insert("unlockedTunings".into(), json!(["tune_balanced"])); }
    }
    let unlocked = save.get("unlockedTunings").and_then(Value::as_array).cloned().unwrap_or_default();
    if unlocked.iter().any(|entry| entry.as_str() == Some(id)) { return (false, cost); }
    if let Some(required) = research_id {
        let researched = save.get("research").and_then(Value::as_array).is_some_and(|items| items.iter().any(|entry| entry.as_str() == Some(required)));
        if !researched { return (false, cost); }
    }
    if revolutions(save) < cost || !set_revolutions(save, revolutions(save) - cost) { return (false, cost); }
    if let Some(items) = save.get_mut("unlockedTunings").and_then(Value::as_array_mut) {
        items.push(Value::String(id.to_owned()));
    }
    if let Some(object) = save.as_object_mut() { object.insert("activeTuningId".into(), Value::String(id.to_owned())); }
    (true, cost)
}

/// Balanced tuning is always selectable; other tunings must already be unlocked.
pub fn select_tuning(save: &mut Value, id: &str) -> bool {
    let allowed = id == "tune_balanced" || save.get("unlockedTunings").and_then(Value::as_array)
        .is_some_and(|items| items.iter().any(|entry| entry.as_str() == Some(id)));
    if !allowed { return false; }
    if let Some(object) = save.as_object_mut() { object.insert("activeTuningId".into(), Value::String(id.to_owned())); true } else { false }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn calibration_cost_and_purchase_match_reference() {
        let mut save = json!({"currencies":{"revolutions":100.0},"calibrationLevels":{"cal_x":2}});
        let cost = calibration_cost(20.0, 1.65, 2.0);
        assert_eq!(cost, 54.0);
        let (ok, paid, level) = purchase_calibration(&mut save, "cal_x", 20.0, 1.65, 10.0);
        assert!(ok); assert_eq!(paid, 54.0); assert_eq!(level, 3.0);
        assert_eq!(save["currencies"]["revolutions"], json!(46.0));
    }
    #[test]
    fn calibration_rejects_max_level_and_insufficient_funds() {
        let mut maxed = json!({"currencies":{"revolutions":100.0},"calibrationLevels":{"cal_x":10}});
        assert!(!purchase_calibration(&mut maxed, "cal_x", 20.0, 1.65, 10.0).0);
        let mut poor = json!({"currencies":{"revolutions":1.0},"calibrationLevels":{}});
        let before = poor.clone();
        assert!(!purchase_calibration(&mut poor, "cal_x", 20.0, 1.65, 10.0).0);
        assert_eq!(poor, before);
    }
    #[test]
    fn tuning_unlock_requires_research_and_funds_then_activates() {
        let mut save = json!({"currencies":{"revolutions":150.0},"research":["res_tri_3"],"unlockedTunings":["tune_balanced"]});
        assert!(unlock_tuning(&mut save, "tune_cryo_coast", 120.0, Some("res_tri_3")).0);
        assert_eq!(save["currencies"]["revolutions"], json!(30.0));
        assert_eq!(save["activeTuningId"], json!("tune_cryo_coast"));
    }
    #[test]
    fn tuning_selection_rejects_locked_ids() {
        let mut save = json!({"unlockedTunings":["tune_balanced"],"activeTuningId":"tune_balanced"});
        assert!(!select_tuning(&mut save, "tune_overdrive"));
        assert!(select_tuning(&mut save, "tune_balanced"));
    }
}
