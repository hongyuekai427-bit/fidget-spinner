//! Compares the Rust engine with outputs recorded from the TypeScript one.
//! Regenerate with `tools/export-rust-fixtures.ts`.

use serde_json::{json, Value};
use spinner_core::economy::{self as eco, Action, NodeGroup};
use spinner_core::{format, physics, save, stats, SaveData};

fn close(rust: &Value, ts: &Value, path: &str) {
    match (rust, ts) {
        (Value::Number(a), Value::Number(b)) => {
            let (a, b) = (a.as_f64().unwrap(), b.as_f64().unwrap());
            assert!(
                (a - b).abs() <= 1e-9 * b.abs().max(1.0),
                "{path}: rust {a}, ts {b}"
            );
        }
        (Value::Array(a), Value::Array(b)) => {
            assert_eq!(a.len(), b.len(), "{path}: length");
            a.iter()
                .zip(b)
                .enumerate()
                .for_each(|(i, (a, b))| close(a, b, &format!("{path}[{i}]")));
        }
        (Value::Object(a), Value::Object(b)) => {
            assert_eq!(
                a.len(),
                b.len(),
                "{path}: keys {:?} / {:?}",
                a.keys(),
                b.keys()
            );
            for (k, v) in b {
                close(a.get(k).unwrap_or(&Value::Null), v, &format!("{path}.{k}"));
            }
        }
        _ => assert_eq!(rust, ts, "{path}"),
    }
}

fn fixtures() -> Value {
    serde_json::from_str(include_str!("fixtures/ts.json")).unwrap()
}

fn load(v: &Value) -> SaveData {
    serde_json::from_value(v.clone()).unwrap()
}

fn value<T: serde::Serialize>(t: &T) -> Value {
    serde_json::to_value(t).unwrap()
}

#[test]
fn default_save() {
    close(
        &value(&eco::create_default_save(1000.0)),
        &fixtures()["scenarios"][0]["save"],
        "save",
    );
}

#[test]
fn effective_stats() {
    for (i, sc) in fixtures()["scenarios"]
        .as_array()
        .unwrap()
        .iter()
        .enumerate()
    {
        let s = stats::compute_effective_stats(&load(&sc["save"]));
        let t = &sc["stats"];
        let numbers = [
            ("massGrams", s.mass_grams),
            ("inertia", s.inertia),
            ("coulombFriction", s.coulomb_friction),
            ("viscousFriction", s.viscous_friction),
            ("aeroDrag", s.aero_drag),
            ("bearingEfficiency", s.bearing_efficiency),
            ("imbalance", s.imbalance),
            ("stabilityBase", s.stability_base),
            ("vibrationFactor", s.vibration_factor),
            ("thermalDissipation", s.thermal_dissipation),
            ("heatGeneration", s.heat_generation),
            ("durability", s.durability),
            ("spinTorque", s.spin_torque),
            ("maxRpm", s.max_rpm),
            ("spinPointMult", s.spin_point_mult),
            ("researchMult", s.research_mult),
            ("materialMult", s.material_mult),
            ("autoRepairPerSec", s.auto_repair_per_sec),
            ("acousticClarity", s.acoustic_clarity),
            ("clearanceStability", s.clearance_stability),
        ];
        for (k, v) in numbers {
            close(&json!(v), &t[k], &format!("scenario {i} {k}"));
        }
        let looks = json!([
            s.bearing_class,
            s.arms,
            s.weight_shape,
            s.body_material.id,
            s.accent_hex,
            s.bearing_color_hex,
            s.visual_traits,
            s.visual_glow_hex
        ]);
        let want = json!([
            t["bearingClass"],
            t["arms"],
            t["weightShape"],
            t["bodyMaterial"],
            t["accentHex"],
            t["bearingColorHex"],
            t["visualTraits"],
            t["visualGlowHex"]
        ]);
        close(&looks, &want, "visuals");
    }
}

#[test]
fn twenty_second_simulations() {
    for sc in fixtures()["scenarios"].as_array().unwrap() {
        let data = load(&sc["save"]);
        let st = stats::compute_effective_stats(&data);
        for sim in sc["sims"].as_array().unwrap() {
            let tech = sim["tech"].as_str().unwrap();
            let mut state = physics::create_initial_physics(&data);
            physics::apply_manual_spin(&mut state, &st, tech, 0.9, None);
            let mut earned = [0.0; 4];
            let mut samples = Vec::new();
            for i in 0..1200 {
                let r = physics::step_physics(&mut state, &st, 1.0 / 60.0, tech);
                earned[0] += r.earned_spin_points;
                earned[1] += r.earned_research;
                earned[2] += r.earned_materials;
                earned[3] += r.signed_revolutions_delta;
                if i % 120 == 0 {
                    samples.push(value(&state));
                }
            }
            close(&json!(samples), &sim["samples"], tech);
            close(&json!(earned), &sim["earned"], "earned");
            physics::apply_brake_stop(&mut state);
            close(&value(&state), &sim["braked"], "braked");
        }
    }
}

#[test]
fn bulk_buying_prestige_and_milestones() {
    for (i, sc) in fixtures()["scenarios"]
        .as_array()
        .unwrap()
        .iter()
        .enumerate()
    {
        let base = load(&sc["save"]);
        for (name, want) in sc["bulk"].as_object().unwrap() {
            let mut s = base.clone();
            let action = if name.ends_with("_buy") {
                Action::Buy
            } else {
                Action::Upgrade
            };
            let r = match name.split('_').next().unwrap() {
                "bearings" => eco::buy_all_nodes(&mut s, NodeGroup::Bearings, action),
                "body" => eco::buy_all_nodes(&mut s, NodeGroup::Body, action),
                "equipment" => eco::buy_all_equipment(&mut s, action),
                "evolutions" => eco::buy_all_evolutions(&mut s, action, 1000.0),
                _ => eco::buy_all_materials(&mut s),
            };
            close(
                &json!(r.purchases),
                &want["purchases"],
                &format!("{i} {name}"),
            );
            close(&value(&s), &want["save"], &format!("{i} {name}"));
        }
        close(
            &value(&eco::prestige_reset(&base, 1000.0)),
            &sc["prestige"],
            "prestige",
        );
        close(
            &json!(eco::maintenance_cost(&base)),
            &sc["maintenance"],
            "maintenance",
        );
        let mut s = base.clone();
        (
            s.stats.total_spins,
            s.stats.peak_rpm_ever,
            s.stats.longest_spin_sec,
        ) = (500.0, 3000.0, 200.0);
        let p = physics::create_initial_physics(&s);
        eco::evaluate_milestones_and_challenges(&mut s, &p);
        close(&value(&s), &sc["milestones"], "milestones");
    }
}

#[test]
fn saves_are_byte_compatible() {
    for sc in fixtures()["scenarios"].as_array().unwrap() {
        let text = sc["serialized"].as_str().unwrap();
        let loaded = save::deserialize(text, 1000.0).expect("TypeScript save loads");
        // The writer must reproduce TypeScript byte for byte, checksum included.
        assert_eq!(save::serialize(&load(&sc["save"]), 1000.0), text);
        let b64 = save::export_base64(&loaded, 1000.0).unwrap();
        assert_eq!(save::deserialize(&b64, 1000.0).unwrap(), loaded);
        assert!(save::deserialize(
            &text.replace("\"prestigeCount\":0", "\"prestigeCount\":9"),
            1.0
        )
        .is_err());
    }
}

#[test]
fn number_formatting() {
    let f = fixtures();
    for row in f["formatNum"].as_array().unwrap() {
        assert_eq!(
            format::format_num(row[0].as_f64().unwrap()),
            row[1].as_str().unwrap()
        );
    }
    for row in f["formatDuration"].as_array().unwrap() {
        assert_eq!(
            format::format_duration(row[0].as_f64().unwrap()),
            row[1].as_str().unwrap()
        );
    }
}
