//! Maintenance pricing and save mutation rules.
use serde_json::{Number, Value};

fn number(value: &Value, key: &str) -> f64 {
    value.get(key).and_then(Value::as_f64).unwrap_or(0.0)
}
fn set_number(value: &mut Value, key: &str, next: f64) {
    if let (Some(object), Some(number)) = (value.as_object_mut(), Number::from_f64(next)) {
        object.insert(key.to_owned(), Value::Number(number));
    }
}

pub fn maintenance_cost(save: &Value) -> f64 {
    let bearing = save.get("bearingCondition").and_then(Value::as_f64).unwrap_or(82.0);
    let mechanical = save.get("mechanicalCondition").and_then(Value::as_f64).unwrap_or(88.0);
    let prestige = save.get("prestigeTier").and_then(Value::as_f64).unwrap_or(0.0);
    let wear_total = (100.0 - bearing) + (100.0 - mechanical) * 0.6;
    (wear_total * 0.8 * 1.25_f64.powf(prestige)).round().max(0.0)
}

/// Mutates only the save fields affected by service. The host owns physics/audio/UI/persistence.
pub fn purchase_maintenance(save: &mut Value) -> (bool, f64) {
    let cost = maintenance_cost(save);
    let available = save.get("currencies").and_then(|v| v.get("spinPoints")).and_then(Value::as_f64).unwrap_or(0.0);
    if available < cost { return (false, cost); }
    if let Some(currencies) = save.get_mut("currencies") {
        set_number(currencies, "spinPoints", available - cost);
    } else {
        return (false, cost);
    }
    set_number(save, "bearingCondition", 100.0);
    set_number(save, "mechanicalCondition", 100.0);
    let count = save.get("stats").and_then(|v| v.get("totalMaintenanceCount")).and_then(Value::as_f64).unwrap_or(0.0);
    if let Some(stats) = save.get_mut("stats") {
        set_number(stats, "totalMaintenanceCount", count + 1.0);
    }
    (true, cost)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn prices_and_repairs_with_currency_deduction() {
        let mut save = json!({"bearingCondition":50.0,"mechanicalCondition":60.0,"prestigeTier":2,
          "currencies":{"spinPoints":100.0},"stats":{"totalMaintenanceCount":4}});
        let (purchased, cost) = purchase_maintenance(&mut save);
        assert!(purchased);
        assert_eq!(cost, 44.0);
        assert_eq!(save["currencies"]["spinPoints"], json!(56.0));
        assert_eq!(save["bearingCondition"], json!(100.0));
        assert_eq!(save["mechanicalCondition"], json!(100.0));
        assert_eq!(save["stats"]["totalMaintenanceCount"], json!(5.0));
    }

    #[test]
    fn insufficient_funds_leave_save_unchanged() {
        let mut save = json!({"bearingCondition":50.0,"mechanicalCondition":60.0,"prestigeTier":2,
          "currencies":{"spinPoints":1.0},"stats":{"totalMaintenanceCount":4}});
        let before = save.clone();
        let (purchased, _) = purchase_maintenance(&mut save);
        assert!(!purchased);
        assert_eq!(save, before);
    }
}
