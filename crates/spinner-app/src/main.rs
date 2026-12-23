//! Native desktop front end. Flat 2D for now; the 3D scene and audio are still to port.

use macroquad::prelude::*;
use spinner_core::data::DATA;
use spinner_core::economy::{self, Action, NodeGroup};
use spinner_core::format::{format_duration, format_num};
use spinner_core::session::Session;
use spinner_core::{physics, save};
use std::f32::consts::TAU;

const SAVE_FILE: &str = "spinner-save.json";

fn now_ms() -> f64 {
    macroquad::miniquad::date::now() * 1000.0
}

fn load() -> (Session, bool, String) {
    match std::fs::read_to_string(SAVE_FILE) {
        Ok(text) => match save::deserialize(&text, now_ms()) {
            Ok(s) => (Session::new(s), true, "Save loaded".into()),
            // Never overwrite a save that could not be read.
            Err(e) => (
                Session::new(economy::create_default_save(now_ms())),
                false,
                format!("{SAVE_FILE}: {e} Autosave is off."),
            ),
        },
        Err(e) => {
            let fresh = e.kind() == std::io::ErrorKind::NotFound;
            (
                Session::new(economy::create_default_save(now_ms())),
                fresh,
                "New game".into(),
            )
        }
    }
}

fn store(game: &Session) -> std::io::Result<()> {
    std::fs::write(SAVE_FILE, save::serialize(&game.save, now_ms()))
}

fn rgb(hex: u32) -> Color {
    Color::from_rgba((hex >> 16) as u8, (hex >> 8) as u8, hex as u8, 255)
}

fn draw_spinner(game: &Session, center: Vec2, size: f32) {
    let angle = game.physics.angle as f32;
    let arms = game.stats.arms.max(2);
    let body = rgb(game.stats.body_material.color_hex);
    let accent = rgb(game.stats.accent_hex);
    for i in 0..arms {
        let a = angle + f32::from(i) * TAU / f32::from(arms);
        let tip = center + vec2(a.cos(), a.sin()) * size;
        draw_line(center.x, center.y, tip.x, tip.y, size * 0.42, body);
        draw_circle(tip.x, tip.y, size * 0.34, body);
        draw_circle(tip.x, tip.y, size * 0.2, accent);
    }
    draw_circle(center.x, center.y, size * 0.44, body);
    draw_circle(
        center.x,
        center.y,
        size * 0.34,
        rgb(game.stats.bearing_color_hex),
    );
    for i in 0..8 {
        let ratio = physics::compute_bearing_kinematics(0.386, 0.088).cage_ratio as f32;
        let a = angle * ratio + i as f32 * TAU / 8.0;
        let ball = center + vec2(a.cos(), a.sin()) * size * 0.25;
        draw_circle(ball.x, ball.y, size * 0.055, LIGHTGRAY);
    }
    draw_circle(center.x, center.y, size * 0.16, accent);
}

#[macroquad::main("Infinite Spin")]
async fn main() {
    let (mut game, can_save, mut note) = load();
    let mut since_save = 0.0;
    let mut drag_start: Option<(Vec2, f64)> = None;
    prevent_quit();

    loop {
        let center = vec2(screen_width() * 0.5, screen_height() * 0.52);
        let size = screen_height().min(screen_width()) * 0.22;

        // Drag around the spinner and release to flick.
        if is_mouse_button_pressed(MouseButton::Left) {
            drag_start = Some((mouse_position().into(), get_time()));
        }
        if is_mouse_button_released(MouseButton::Left) {
            if let Some((start, at)) = drag_start.take() {
                let end: Vec2 = mouse_position().into();
                let (a, b) = (start - center, end - center);
                let turn = a.perp_dot(b).atan2(a.dot(b)) as f64;
                let speed = turn.abs() / (get_time() - at).max(0.016);
                let strength = physics::compute_swipe_strength(speed);
                if strength > 0.0 && turn.abs() > 0.05 {
                    game.flick(strength, Some(turn.signum()));
                }
            }
        }
        if is_key_pressed(KeyCode::Space) {
            game.flick(0.7, None);
        }
        if is_key_pressed(KeyCode::B) {
            physics::apply_brake_stop(&mut game.physics);
        }
        let keys = [
            KeyCode::Key1,
            KeyCode::Key2,
            KeyCode::Key3,
            KeyCode::Key4,
            KeyCode::Key5,
        ];
        for (key, tech) in keys.into_iter().zip(&DATA.techniques) {
            if is_key_pressed(key) {
                game.save.active_technique = tech.id.clone();
                note = format!("Technique: {}", tech.name);
            }
        }

        let mut bought = None;
        if is_key_pressed(KeyCode::U) {
            let s = &mut game.save;
            let mut n = 0;
            for group in [NodeGroup::Bearings, NodeGroup::Body] {
                n += economy::buy_all_nodes(s, group, Action::Buy).purchases;
                n += economy::buy_all_nodes(s, group, Action::Upgrade).purchases;
            }
            bought = Some(("parts", n));
        }
        if is_key_pressed(KeyCode::M) {
            bought = Some((
                "materials",
                economy::buy_all_materials(&mut game.save).purchases,
            ));
        }
        if is_key_pressed(KeyCode::E) {
            let n = economy::buy_all_equipment(&mut game.save, Action::Buy).purchases
                + economy::buy_all_equipment(&mut game.save, Action::Upgrade).purchases;
            bought = Some(("equipment", n));
        }
        if is_key_pressed(KeyCode::V) {
            let n = economy::buy_all_evolutions(&mut game.save, Action::Buy, now_ms()).purchases
                + economy::buy_all_evolutions(&mut game.save, Action::Upgrade, now_ms()).purchases;
            bought = Some(("evolutions", n));
        }
        if let Some((what, n)) = bought {
            game.refresh_stats();
            note = format!("Bought {n} {what}");
        }

        if let Some(earned) = game.tick(f64::from(get_frame_time()), now_ms()) {
            note = format!("Earned: {earned}");
        }

        since_save += get_frame_time();
        let quitting = is_quit_requested();
        if can_save && (since_save > 12.0 || quitting) {
            since_save = 0.0;
            if let Err(e) = store(&game) {
                note = format!("Could not save: {e}");
            }
        }
        if quitting {
            break;
        }

        clear_background(Color::from_rgba(14, 16, 22, 255));
        draw_spinner(&game, center, size);
        let c = &game.save.currencies;
        let p = &game.physics;
        let lines = [
            format!(
                "SP {}   RD {}   MAT {}   REV {}",
                format_num(c.spin_points),
                format_num(c.research_data),
                format_num(c.materials),
                format_num(c.revolutions)
            ),
            format!(
                "RPM {}   Grade {:?}   Time {}",
                format_num(p.rpm),
                p.spin_quality,
                format_duration(p.current_spin_time)
            ),
            note.clone(),
        ];
        for (i, line) in lines.iter().enumerate() {
            draw_text(line, 20.0, 34.0 + 28.0 * i as f32, 28.0, WHITE);
        }
        let help = "Space/drag: spin  B: brake  1-5: technique  U: parts  M: materials  E: gear  V: evolve";
        draw_text(help, 20.0, screen_height() - 20.0, 20.0, GRAY);
        next_frame().await;
    }
}
