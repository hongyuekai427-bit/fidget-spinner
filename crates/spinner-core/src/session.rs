//! The running game: what `App.tsx` does around the physics step.

use crate::economy::evaluate_milestones_and_challenges;
use crate::stats::{compute_effective_stats, EffectiveStats};
use crate::{physics, PhysicsState, SaveData};
use serde_json::json;

pub struct Session {
    pub save: SaveData,
    pub physics: PhysicsState,
    pub stats: EffectiveStats,
    run_points: f64,
}

impl Session {
    pub fn new(save: SaveData) -> Self {
        let physics = physics::create_initial_physics(&save);
        let stats = compute_effective_stats(&save);
        Session {
            save,
            physics,
            stats,
            run_points: 0.0,
        }
    }

    /// Call after buying or equipping anything.
    pub fn refresh_stats(&mut self) {
        self.stats = compute_effective_stats(&self.save);
    }

    pub fn flick(&mut self, strength: f64, direction: Option<f64>) {
        if !self.physics.is_spinning {
            self.run_points = 0.0;
        }
        physics::apply_manual_spin(
            &mut self.physics,
            &self.stats,
            &self.save.active_technique,
            strength,
            direction,
        );
        let stats = &mut self.save.stats;
        stats.total_spins += 1.0;
        stats.peak_rpm_ever = stats.peak_rpm_ever.max(self.physics.rpm);
    }

    /// Advances the game. Returns the name of a challenge or milestone just earned.
    pub fn tick(&mut self, dt: f64, now_ms: f64) -> Option<String> {
        let dt = dt.clamp(0.0, 0.1);
        let technique = self.save.active_technique.clone();
        let res = physics::step_physics(&mut self.physics, &self.stats, dt, &technique);
        let s = &mut self.save;
        s.currencies.spin_points += res.earned_spin_points;
        s.stats.lifetime_spin_points += res.earned_spin_points;
        self.run_points += res.earned_spin_points;
        s.currencies.research_data += res.earned_research;
        s.stats.lifetime_research_data += res.earned_research;
        s.currencies.materials += res.earned_materials;
        s.stats.lifetime_materials += res.earned_materials;
        if res.signed_revolutions_delta != 0.0 {
            physics::apply_fixed_revolution_reward(s, res.signed_revolutions_delta);
            s.stats.total_spin_time_sec += dt;
        }
        let p = &self.physics;
        if p.is_spinning {
            s.stats.longest_spin_sec = s.stats.longest_spin_sec.max(p.current_spin_time);
            s.stats.peak_rpm_ever = s.stats.peak_rpm_ever.max(p.rpm);
            if p.rpm >= 1000.0 {
                s.stats.best_stability_at_high_rpm =
                    s.stats.best_stability_at_high_rpm.max(p.stability);
            }
        }
        if res.just_stopped && res.completed_spin_duration > 1.0 {
            s.stats.spin_history.insert(
                0,
                json!({
                    "timestamp": now_ms,
                    "durationSec": res.completed_spin_duration,
                    "peakRpm": res.completed_spin_peak_rpm,
                    "avgStability": p.stability,
                    "quality": res.completed_spin_quality,
                    "earnedPoints": self.run_points,
                    "technique": technique,
                }),
            );
            s.stats.spin_history.truncate(40);
            self.run_points = 0.0;
        }
        s.bearing_condition = p.bearing_condition;
        s.mechanical_condition = p.mechanical_condition;
        let (milestones, challenges) = evaluate_milestones_and_challenges(s, p);
        challenges.into_iter().chain(milestones).next()
    }
}
