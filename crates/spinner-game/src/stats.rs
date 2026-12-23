use crate::data::{Material, DATA};
use crate::{js_round, Levels, SaveData, StatEffect};

#[derive(Debug, Clone, Default)]
pub struct SubComponentTiers {
    pub ball_tier: f64,
    pub ball_finish_tier: f64,
    pub race_tier: f64,
    pub cage_tier: f64,
    pub lube_tier: f64,
    pub seal_tier: f64,
    pub collar_tier: f64,
    pub cap_tier: f64,
    pub body_finish_tier: f64,
    pub outer_weight_tier: f64,
    pub alloy_tier: f64,
}

#[derive(Debug, Clone)]
pub struct EffectiveStats {
    pub mass_grams: f64,
    pub inertia: f64,
    pub coulomb_friction: f64,
    pub viscous_friction: f64,
    pub aero_drag: f64,
    pub bearing_efficiency: f64,
    pub imbalance: f64,
    pub stability_base: f64,
    pub vibration_factor: f64,
    pub thermal_dissipation: f64,
    pub heat_generation: f64,
    pub durability: f64,
    pub spin_torque: f64,
    pub max_rpm: f64,
    pub spin_point_mult: f64,
    pub research_mult: f64,
    pub material_mult: f64,
    pub auto_repair_per_sec: f64,
    pub acoustic_clarity: f64,
    pub clearance_stability: f64,
    pub bearing_class: String,
    pub arms: u8,
    pub weight_shape: String,
    pub body_material: &'static Material,
    pub accent_hex: u32,
    pub bearing_color_hex: u32,
    /// Unique, in the order first gained.
    pub visual_traits: Vec<String>,
    pub visual_glow_hex: u32,
    pub sub_components: SubComponentTiers,
}

/// Running product/sum of every active `StatEffect`.
struct Acc(StatEffect);

impl Acc {
    fn new() -> Self {
        let (one, zero) = (Some(1.0), Some(0.0));
        Acc(StatEffect {
            friction_mul: one,
            viscous_drag_mul: one,
            aero_drag_mul: one,
            inertia_add: zero,
            inertia_mul: one,
            mass_add: zero,
            stability_add: zero,
            imbalance_mul: one,
            vibration_mul: one,
            thermal_dissipation_mul: one,
            heat_gen_mul: one,
            durability_mul: one,
            spin_torque_mul: one,
            spin_point_mul: one,
            research_mul: one,
            material_mul: one,
            auto_repair_per_sec: zero,
            max_rpm_bonus: zero,
            acoustic_clarity: zero,
            efficiency_bonus: zero,
            clearance_stability: zero,
            bearing_grade_bonus: zero,
        })
    }

    fn apply(&mut self, e: &StatEffect, scale: f64) {
        if scale == 0.0 {
            return;
        }
        macro_rules! mul { ($($f:ident),*) => { $( if let Some(v) = e.$f {
            *self.0.$f.get_or_insert(1.0) *= v.powf(scale); } )* } }
        macro_rules! add { ($($f:ident),*) => { $( if let Some(v) = e.$f {
            *self.0.$f.get_or_insert(0.0) += v * scale; } )* } }
        mul!(
            friction_mul,
            viscous_drag_mul,
            aero_drag_mul,
            inertia_mul,
            imbalance_mul,
            vibration_mul,
            thermal_dissipation_mul,
            heat_gen_mul,
            durability_mul,
            spin_torque_mul,
            spin_point_mul,
            research_mul,
            material_mul
        );
        add!(
            inertia_add,
            mass_add,
            stability_add,
            auto_repair_per_sec,
            max_rpm_bonus,
            acoustic_clarity,
            efficiency_bonus,
            clearance_stability,
            bearing_grade_bonus
        );
    }
}

fn max_family_tier(upgrades: &Levels, prefix: &str, families: &[&str]) -> f64 {
    let mut max = 0.0;
    for (id, &level) in upgrades {
        if !(level > 0.0) {
            continue;
        }
        for family in families {
            if let Some(rest) = id.strip_prefix(&format!("{prefix}_{family}_")) {
                if let Ok(tier) = rest.parse::<f64>() {
                    if tier.is_finite() && tier > max {
                        max = tier;
                    }
                }
            }
        }
    }
    max
}

pub fn compute_effective_stats(save: &SaveData) -> EffectiveStats {
    let data = &*DATA;
    let mut acc = Acc::new();

    let mat = data.material(&save.selected_material_id);
    acc.apply(&mat.stats, 1.0);

    for (id, &level) in &save.bearing_upgrades {
        if let (true, Some(node)) = (level > 0.0, data.bearing_node(id)) {
            acc.apply(&node.effect_per_level, level);
        }
    }
    for (id, &level) in &save.body_upgrades {
        if let (true, Some(node)) = (level > 0.0, data.body_node(id)) {
            acc.apply(&node.effect_per_level, level);
        }
    }

    let mut bearing_class = "crude".to_string();
    let mut arms = 3;
    let mut weight_shape = "none".to_string();
    let mut accent_hex = mat.accent_hex;
    let mut bearing_color_hex = 0x6b5848;
    let mut visual_glow_hex = mat.emissive_hex.unwrap_or(0);

    for id in save.equipped.values() {
        let Some(item) = data.equipment_item(id) else {
            continue;
        };
        acc.apply(&item.base_effect, 1.0);
        let level = save.equipment_levels.get(id).copied().unwrap_or(0.0);
        if level > 0.0 {
            acc.apply(&item.effect_per_level, level);
        }
        let v = &item.visual_style;
        if let Some(c) = &v.bearing_class {
            bearing_class = c.clone();
        }
        if let Some(a) = v.arms {
            arms = a;
        }
        if let Some(w) = &v.weight_shape {
            weight_shape = w.clone();
        }
        if let Some(c) = v.accent_hex.filter(|&c| c != 0) {
            accent_hex = c;
        }
        if item.slot == "bearing" {
            if let Some(c) = v.color_hex.filter(|&c| c != 0) {
                bearing_color_hex = c;
            }
        }
        if let Some(c) = v.glow_hex.filter(|&c| c != 0) {
            visual_glow_hex = c;
        }
    }

    let mut visual_traits: Vec<String> = Vec::new();
    for (id, &stage) in &save.evolutions {
        let Some(evo) = data.evolution(id).filter(|_| stage > 0.0) else {
            continue;
        };
        acc.apply(&evo.effect_per_stage, stage);
        if evo.visual_trait != "none" {
            if !visual_traits.contains(&evo.visual_trait) {
                visual_traits.push(evo.visual_trait.clone());
            }
            if evo.visual_color != 0 {
                visual_glow_hex = evo.visual_color;
            }
        }
    }

    for id in &save.research {
        if let Some(node) = data.research.iter().find(|r| &r.id == id) {
            acc.apply(&node.effect, 1.0);
        }
    }
    for tier in &data.prestige_tiers {
        if save.prestige_tier >= tier.tier {
            acc.apply(&tier.permanent_bonus, 1.0);
        }
    }
    for (id, &level) in &save.prestige_upgrades {
        if let Some(u) = data.prestige_upgrades.iter().find(|u| &u.id == id) {
            if level > 0.0 {
                acc.apply(&u.effect_per_level, level);
            }
        }
    }
    for (id, &level) in &save.calibration_levels {
        if let Some(c) = data.calibrations.iter().find(|c| &c.id == id) {
            if level > 0.0 {
                acc.apply(&c.effect_per_level, level);
            }
        }
    }
    if let Some(t) = data.tunings.iter().find(|t| t.id == save.active_tuning_id) {
        acc.apply(&t.effect, 1.0);
    }

    let a = acc.0;
    let v = |x: Option<f64>| x.unwrap_or(0.0);

    let coulomb_friction = (18.5 * v(a.friction_mul).max(0.00025)).max(0.004);
    let bearing_efficiency =
        (1.0 - (coulomb_friction / 21.0).min(0.95) + v(a.efficiency_bonus)).clamp(0.08, 0.9999);
    let tiers =
        |levels: &Levels, prefix: &str, fams: &[&str]| max_family_tier(levels, prefix, fams);
    let br = &save.bearing_upgrades;
    let bd = &save.body_upgrades;

    EffectiveStats {
        mass_grams: (22.0 + v(a.mass_add)).max(18.0),
        inertia: ((1.1 + v(a.inertia_add)) * v(a.inertia_mul)).max(0.8),
        coulomb_friction,
        viscous_friction: (0.24 * v(a.viscous_drag_mul).max(0.0004)).max(0.0002),
        aero_drag: (0.00048 * v(a.aero_drag_mul).max(0.015)).max(0.00001),
        bearing_efficiency,
        imbalance: (0.72 * v(a.imbalance_mul)).clamp(0.005, 1.0),
        stability_base: (32.0 + v(a.stability_add)).clamp(10.0, 99.8),
        vibration_factor: (1.25 * v(a.vibration_mul)).clamp(0.04, 2.0),
        thermal_dissipation: v(a.thermal_dissipation_mul).max(0.4),
        heat_generation: v(a.heat_gen_mul).max(0.05),
        durability: v(a.durability_mul).max(0.4),
        spin_torque: v(a.spin_torque_mul).max(0.5),
        max_rpm: js_round(
            760.0 + v(a.max_rpm_bonus) + ((bearing_efficiency - 0.1) * 3200.0).max(0.0),
        ),
        spin_point_mult: v(a.spin_point_mul).max(1.0),
        research_mult: v(a.research_mul).max(1.0),
        material_mult: v(a.material_mul).max(1.0),
        auto_repair_per_sec: v(a.auto_repair_per_sec),
        acoustic_clarity: v(a.acoustic_clarity).clamp(0.05, 4.0),
        clearance_stability: v(a.clearance_stability).clamp(0.0, 0.92),
        bearing_class,
        arms,
        weight_shape,
        body_material: mat,
        accent_hex,
        bearing_color_hex,
        visual_traits,
        visual_glow_hex,
        sub_components: SubComponentTiers {
            ball_tier: tiers(br, "br", &["ball_mat"]),
            ball_finish_tier: tiers(br, "br", &["ball_mfg", "surface", "roundness"]),
            race_tier: tiers(br, "br", &["raceway", "tolerances", "geometry"]),
            cage_tier: tiers(br, "br", &["cage"]),
            lube_tier: tiers(br, "br", &["lubrication"]),
            seal_tier: tiers(br, "br", &["seals"]),
            collar_tier: tiers(bd, "bd", &["housing"]),
            cap_tier: tiers(bd, "bd", &["center_hub"]),
            body_finish_tier: tiers(bd, "bd", &["finishing"]),
            outer_weight_tier: tiers(bd, "bd", &["outer_wt"]),
            alloy_tier: tiers(bd, "bd", &["alloy_treat"]),
        },
    }
}
