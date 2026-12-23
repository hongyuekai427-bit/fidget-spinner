//! Small progression/economy rules that mutate normalized save state.

use serde_json::{Number, Value};

fn read_number(object: &Value, key: &str) -> f64 {
    object.get(key).and_then(Value::as_f64).unwrap_or(0.0)
}

fn write_number(object: &mut Value, key: &str, value: f64) {
    if let (Some(map), Some(number)) = (object.as_object_mut(), Number::from_f64(value)) {
        map.insert(key.to_owned(), Value::Number(number));
    }
}

/// Awards one fixed REV for each completed full signed revolution.
///
/// Forward and reverse rotation share a persisted signed fractional accumulator,
/// so oscillation in opposite directions cancels instead of producing currency.
pub fn apply_fixed_revolution_reward(save: &mut Value, signed_revolutions_delta: f64) -> f64 {
    if !signed_revolutions_delta.is_finite() || signed_revolutions_delta == 0.0 {
        return 0.0;
    }

    let Some(stats) = save.get_mut("stats") else { return 0.0; };
    let previous_fraction = read_number(stats, "fractionalRevolutions");
    let next_fraction = previous_fraction + signed_revolutions_delta;
    let earned = (next_fraction.abs() + 1e-9).floor();

    if earned > 0.0 {
        let fraction_sign = if next_fraction >= 0.0 { 1.0 } else { -1.0 };
        let remainder = next_fraction - fraction_sign * earned;
        write_number(stats, "fractionalRevolutions", if remainder.abs() < 1e-9 { 0.0 } else { remainder });
        let total_revolutions = read_number(stats, "totalRevolutions");
        write_number(stats, "totalRevolutions", total_revolutions + earned);

        if let Some(currencies) = save.get_mut("currencies") {
            let revolutions = read_number(currencies, "revolutions");
            write_number(currencies, "revolutions", revolutions + earned);
        }
        earned
    } else {
        write_number(stats, "fractionalRevolutions", next_fraction);
        0.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn save() -> Value {
        json!({
            "stats": { "fractionalRevolutions": 0.0, "totalRevolutions": 0.0 },
            "currencies": { "revolutions": 0.0, "spinPoints": 17.0 }
        })
    }

    #[test]
    fn fractional_motion_accumulates_and_awards_whole_revolutions() {
        let mut data = save();
        assert_eq!(apply_fixed_revolution_reward(&mut data, 0.4), 0.0);
        assert_eq!(apply_fixed_revolution_reward(&mut data, 0.5), 0.0);
        assert_eq!(apply_fixed_revolution_reward(&mut data, 0.3), 1.0);
        assert!((data["stats"]["fractionalRevolutions"].as_f64().unwrap() - 0.2).abs() < 1e-12);
        assert_eq!(data["stats"]["totalRevolutions"], json!(1.0));
        assert_eq!(data["currencies"]["revolutions"], json!(1.0));
        assert_eq!(data["currencies"]["spinPoints"], json!(17.0));
    }

    #[test]
    fn opposite_directions_cancel_and_keep_signed_remainder() {
        let mut data = save();
        for _ in 0..20 {
            assert_eq!(apply_fixed_revolution_reward(&mut data, 0.25), 0.0);
            assert_eq!(apply_fixed_revolution_reward(&mut data, -0.25), 0.0);
        }
        assert_eq!(data["currencies"]["revolutions"], json!(0.0));

        assert_eq!(apply_fixed_revolution_reward(&mut data, -1.35), 1.0);
        assert!((data["stats"]["fractionalRevolutions"].as_f64().unwrap() + 0.35).abs() < 1e-12);
        assert_eq!(apply_fixed_revolution_reward(&mut data, -0.65), 1.0);
        assert_eq!(data["stats"]["totalRevolutions"], json!(2.0));
        assert_eq!(data["currencies"]["revolutions"], json!(2.0));
        assert_eq!(data["stats"]["fractionalRevolutions"], json!(0.0));
    }

    #[test]
    fn invalid_or_zero_delta_does_not_change_save() {
        let mut data = save();
        let original = data.clone();
        assert_eq!(apply_fixed_revolution_reward(&mut data, f64::NAN), 0.0);
        assert_eq!(apply_fixed_revolution_reward(&mut data, f64::INFINITY), 0.0);
        assert_eq!(apply_fixed_revolution_reward(&mut data, 0.0), 0.0);
        assert_eq!(data, original);
    }
}
