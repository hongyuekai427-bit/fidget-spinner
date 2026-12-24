#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
//! Native desktop front end: spinner on the left, upgrade panels on the right.

mod actions;
mod format;
mod session;

use eframe::egui::{self, Color32, Pos2, RichText, Sense, Vec2};
use format::{format_duration, format_num};
use serde_json::Value;
use session::{export_text, import_text, load_save, new_save, number, stored_form, Session, CONTENT};
use spinner_core::physics_math::{compute_swipe_strength, default_bearing_kinematics};
use spinner_core::physics_sim::apply_brake_stop;
use std::f32::consts::TAU;

fn now_ms() -> f64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0.0, |d| d.as_millis() as f64)
}

const SAVE_FILE: &str = "spinner-save.json";
const BACKUP_FILE: &str = "spinner-save.backup.json";

fn load() -> (Session, bool, String) {
    match std::fs::read_to_string(SAVE_FILE) {
        Ok(text) => match load_save(&text, now_ms()) {
            Ok(s) => (Session::new(s), true, "Save loaded".into()),
            // Never overwrite a save that could not be read.
            Err(e) => (
                Session::new(new_save(now_ms())),
                false,
                format!("{SAVE_FILE}: {e} Autosave is off."),
            ),
        },
        Err(e) => {
            let fresh = e.kind() == std::io::ErrorKind::NotFound;
            (
                Session::new(new_save(now_ms())),
                fresh,
                "New game".into(),
            )
        }
    }
}

fn store(game: &Session) -> std::io::Result<()> {
    std::fs::write(SAVE_FILE, stored_form(&game.save, now_ms()))
}

#[derive(Clone, Copy, PartialEq)]
enum Tab { Bearings, Body, Gear, Evolve, Research, Prestige, Engineer, Stats }

const TABS: [(Tab, &str); 8] = [
    (Tab::Bearings, "Bearings"), (Tab::Body, "Body"), (Tab::Gear, "Gear"), (Tab::Evolve, "Evolve"),
    (Tab::Research, "Research"), (Tab::Prestige, "Prestige"), (Tab::Engineer, "Engineering"), (Tab::Stats, "Stats"),
];

struct App {
    game: Session,
    can_save: bool,
    note: String,
    tab: Tab,
    since_save: f32,
    drag: Option<(f32, f64)>,
    confirm_prestige: bool,
    import_box: String,
}

type Act = fn(&mut Value, &Value) -> bool;

/// One card: title, description, status, and buttons that are enabled only if they would work.
type Button<'a> = (&'a str, &'a dyn Fn(&mut Value) -> bool);

fn card(ui: &mut egui::Ui, save: &mut Value, node: &Value, status: String, buttons: &[Button]) -> bool {
    card_with_note(ui, save, node, status, None, buttons)
}

fn card_with_note(ui: &mut egui::Ui, save: &mut Value, node: &Value, status: String, note: Option<String>, buttons: &[Button]) -> bool {
    let mut changed = false;
    ui.group(|ui| {
        ui.set_width(ui.available_width());
        ui.horizontal(|ui| {
            ui.label(RichText::new(node["name"].as_str().unwrap_or("?")).strong());
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                ui.label(RichText::new(status).color(Color32::LIGHT_BLUE));
            });
        });
        ui.label(RichText::new(node["description"].as_str().unwrap_or("")).small().weak());
        if let Some(note) = note {
            ui.label(RichText::new(note).small().color(Color32::YELLOW));
        }
        ui.horizontal(|ui| {
            for (label, act) in buttons {
                let possible = act(&mut save.clone());
                if ui.add_enabled(possible, egui::Button::new(*label)).clicked() {
                    changed |= act(save);
                }
            }
        });
    });
    changed
}

fn list(key: &str) -> impl Iterator<Item = &'static Value> {
    CONTENT.raw[key].as_array().into_iter().flatten()
}

fn price(amount: f64, currency: &Value) -> String {
    let short = match currency.as_str().unwrap_or("") {
        "spinPoints" => "SP", "researchData" => "RD", "materials" => "MAT",
        "revolutions" => "REV", "prestigeTokens" => "PT", other => other,
    };
    format!("{} {short}", format_num(amount))
}

/// Cards for a table where one action applies to each entry.
fn simple(ui: &mut egui::Ui, save: &mut Value, key: &str, label: &str, act: Act, status: impl Fn(&Value, &Value) -> String) -> bool {
    let mut changed = false;
    for node in list(key) {
        let text = status(save, node);
        changed |= card(ui, save, node, text, &[(label, &|s| act(s, node))]);
    }
    changed
}

fn upgrades(ui: &mut egui::Ui, save: &mut Value, families: &str, nodes: &str, levels: &str) -> bool {
    let mut changed = false;
    for family in list(families) {
        egui::CollapsingHeader::new(family["name"].as_str().unwrap_or("?")).id_salt(&family["id"]).show(ui, |ui| {
            for node in list(nodes).filter(|n| n["familyId"] == family["id"]) {
                let level = number(&save[levels][node["id"].as_str().unwrap_or("")]);
                let cost = number(&node["baseCost"]) * number(&node["costGrowth"]).powf(level);
                let status = format!("T{}  Lv {}/{}  {}", node["tier"], level, node["maxLevel"], price(cost.round(), &node["costCurrency"]));
                let note = actions::lock_reason(save, levels, node);
                changed |= card_with_note(ui, save, node, status, note, &[
                    ("Unlock tier (REV)", &|s| actions::unlock_tier(s, levels, node)),
                    ("Buy level", &|s| actions::buy_level(s, levels, node)),
                ]);
            }
        });
    }
    changed
}

impl App {
    fn panel(&mut self, ui: &mut egui::Ui) {
        let mut bulk = None;
        ui.horizontal(|ui| {
            let label = match self.tab {
                Tab::Bearings | Tab::Body => "Buy all parts",
                Tab::Gear => "Buy and upgrade all gear",
                Tab::Evolve => "Evolve all",
                _ => return,
            };
            if ui.button(label).clicked() {
                bulk = Some(match self.tab {
                    Tab::Gear => self.game.buy_equipment(),
                    Tab::Evolve => self.game.buy_evolutions(now_ms()),
                    Tab::Body => self.game.buy_materials() + self.game.buy_parts(),
                    _ => self.game.buy_parts(),
                });
            }
        });
        if let Some(n) = bulk {
            self.note = format!("Bought {n}");
        }
        let save = &mut self.game.save;
        let changed = match self.tab {
            Tab::Bearings => upgrades(ui, save, "bearingFamilies", "bearingUpgrades", "bearingUpgrades"),
            Tab::Body => {
                ui.heading("Materials");
                let mut changed = false;
                for node in list("materials") {
                    let status = price(number(&node["unlockCost"]), &node["costCurrency"]);
                    changed |= card(ui, save, node, status, &[
                        ("Manufacture", &|s| actions::make_material(s, node)),
                        ("Use", &|s| actions::use_material(s, node)),
                    ]);
                }
                ui.heading("Weights and shape");
                changed | upgrades(ui, save, "bodyFamilies", "bodyUpgrades", "bodyUpgrades")
            }
            Tab::Gear => {
                let mut changed = false;
                for node in list("equipment") {
                    let id = node["id"].as_str().unwrap_or("");
                    let slot = node["slot"].as_str().unwrap_or("");
                    let worn = if save["equipped"][slot] == node["id"] { "  EQUIPPED" } else { "" };
                    let status = format!("{slot}  Lv {}{worn}  {}", number(&save["equipmentLevels"][id]), price(number(&node["unlockCost"]), &node["costCurrency"]));
                    changed |= card(ui, save, node, status, &[
                        ("Manufacture", &|s| actions::make_equipment(s, node)),
                        ("Equip", &|s| actions::equip(s, node)),
                        ("Upgrade (SP)", &|s| actions::upgrade_equipment(s, node)),
                    ]);
                }
                changed
            }
            Tab::Evolve => {
                let mut changed = false;
                for node in list("evolutions") {
                    let stage = number(&save["evolutions"][node["id"].as_str().unwrap_or("")]);
                    let status = format!("Stage {stage}/{}", node["stages"]);
                    changed |= card(ui, save, node, status, &[("Evolve", &|s| actions::evolve(s, node, now_ms()))]);
                }
                changed
            }
            Tab::Research => simple(ui, save, "research", "Research", actions::research, |s, n| {
                let done = s["research"].as_array().is_some_and(|r| r.contains(&n["id"]));
                if done { "DONE".into() } else { price(number(&n["cost"]), &Value::from("researchData")) }
            }),
            Tab::Prestige => simple(ui, save, "prestigeUpgrades", "Buy", actions::prestige_upgrade, |s, n| {
                format!("Lv {}/{}", number(&s["prestigeUpgrades"][n["id"].as_str().unwrap_or("")]), n["maxLevel"])
            }),
            Tab::Engineer => {
                ui.label(format!("Bearing {:.0}%    Mechanism {:.0}%", number(&save["bearingCondition"]), number(&save["mechanicalCondition"])));
                if ui.add_enabled(actions::maintain(&mut save.clone()), egui::Button::new("Service bearing and mechanism")).clicked() {
                    actions::maintain(save);
                    self.game = Session::new(self.game.save.clone());
                    return;
                }
                ui.heading("Calibration");
                let mut changed = simple(ui, save, "calibrations", "Calibrate (REV)", actions::calibrate, |s, n| {
                    format!("Lv {}/{}", number(&s["calibrationLevels"][n["id"].as_str().unwrap_or("")]), n["maxLevel"])
                });
                ui.heading("Tunings");
                changed |= simple(ui, save, "tunings", "Unlock / select", actions::tuning, |s, n| {
                    if s["activeTuningId"] == n["id"] { "ACTIVE".into() } else { price(number(&n["unlockCostRev"]), &Value::from("revolutions")) }
                });
                changed
            }
            Tab::Stats => {
                for (label, key) in [("Total spins", "totalSpins"), ("Peak RPM", "peakRpmEver"), ("Longest spin (s)", "longestSpinSec"), ("Lifetime SP", "lifetimeSpinPoints"), ("Lifetime revolutions", "totalRevolutions")] {
                    ui.label(format!("{label}: {}", format_num(number(&save["stats"][key]))));
                }
                false
            }
        };
        if changed {
            self.game.refresh_stats();
        }
        if self.tab == Tab::Stats {
            self.transfer(ui);
        }
        if self.tab == Tab::Prestige {
            self.ascension(ui);
        }
    }

    /// Move progress between this app and the web game.
    fn transfer(&mut self, ui: &mut egui::Ui) {
        ui.separator();
        ui.heading("Export");
        if ui.button("Copy save to clipboard").clicked() {
            ui.ctx().copy_text(export_text(&self.game.save, now_ms()));
            self.note = "Save copied".into();
        }
        ui.heading("Import");
        ui.label("Paste a save from the web game or this app. It replaces your progress.");
        egui::ScrollArea::vertical().id_salt("import").max_height(120.0).show(ui, |ui| {
            ui.add(egui::TextEdit::multiline(&mut self.import_box).desired_width(f32::INFINITY));
        });
        if ui.add_enabled(!self.import_box.trim().is_empty(), egui::Button::new("Import")).clicked() {
            self.note = match self.import_save() {
                Ok(()) => format!("Imported. Previous save kept in {BACKUP_FILE}"),
                Err(e) => format!("Import failed: {e}"),
            };
        }
    }

    fn import_save(&mut self) -> Result<(), String> {
        let save = import_text(&self.import_box, now_ms())?;
        // Keep the old file first; if that fails, change nothing.
        match std::fs::copy(SAVE_FILE, BACKUP_FILE) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e.to_string()),
            _ => {}
        }
        self.game = Session::new(save);
        self.can_save = true;
        self.import_box.clear();
        self.save_now();
        Ok(())
    }

    fn ascension(&mut self, ui: &mut egui::Ui) {
        ui.separator();
        let Some(tier) = actions::next_prestige(&self.game.save) else {
            ui.label("Highest prestige tier reached.");
            return;
        };
        let need = number(&tier["minLifetimeSpinPoints"]);
        let have = number(&self.game.save["stats"]["lifetimeSpinPoints"]);
        ui.label(format!("Next: {} (needs {} lifetime SP)", tier["name"].as_str().unwrap_or("?"), format_num(need)));
        ui.add(egui::ProgressBar::new((have / need.max(1.0)).min(1.0) as f32).show_percentage());
        let label = if self.confirm_prestige { "Confirm: this resets your upgrades" } else { "Ascend" };
        if ui.add_enabled(have >= need, egui::Button::new(label)).clicked() {
            if self.confirm_prestige && actions::ascend(&mut self.game, now_ms()) {
                self.note = "Ascended".into();
            }
            self.confirm_prestige = !self.confirm_prestige;
        }
    }

    fn spinner(&mut self, ui: &mut egui::Ui) {
        let (rect, response) = ui.allocate_exact_size(ui.available_size(), Sense::drag());
        let center = rect.center();
        let size = rect.width().min(rect.height()) * 0.24;
        let now = ui.input(|i| i.time);
        let pointer_angle = response.interact_pointer_pos().map(|p| (p - center).angle());
        if response.drag_started() {
            self.drag = pointer_angle.map(|a| (a, now));
        }
        if response.drag_stopped() {
            if let (Some((start, at)), Some(end)) = (self.drag.take(), pointer_angle) {
                let turn = f64::from((end - start + TAU / 2.0).rem_euclid(TAU) - TAU / 2.0);
                let strength = compute_swipe_strength(turn.abs() / (now - at).max(0.016));
                if strength > 0.0 && turn.abs() > 0.05 {
                    self.game.flick(strength, Some(if turn < 0.0 { -1 } else { 1 }));
                }
            }
        }
        let rgb = |hex: u32| Color32::from_rgb((hex >> 16) as u8, (hex >> 8) as u8, hex as u8);
        let stats = &self.game.stats;
        let (body, accent) = (rgb(stats.body_material.color_hex), rgb(stats.accent_hex));
        let angle = self.game.physics.angle as f32;
        let at = |a: f32, r: f32| -> Pos2 { center + Vec2::angled(a) * r };
        let painter = ui.painter();
        let arms = stats.arms.max(2);
        for i in 0..arms {
            let a = angle + f32::from(i) * TAU / f32::from(arms);
            painter.line_segment([center, at(a, size)], (size * 0.42, body));
            painter.circle_filled(at(a, size), size * 0.34, body);
            painter.circle_filled(at(a, size), size * 0.2, accent);
        }
        painter.circle_filled(center, size * 0.44, body);
        painter.circle_filled(center, size * 0.34, rgb(stats.bearing_color_hex));
        let ratio = default_bearing_kinematics().cage_ratio as f32;
        for i in 0..8 {
            painter.circle_filled(at(angle * ratio + i as f32 * TAU / 8.0, size * 0.25), size * 0.055, Color32::LIGHT_GRAY);
        }
        painter.circle_filled(center, size * 0.16, accent);
    }
}

impl eframe::App for App {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        let dt = ctx.input(|i| i.stable_dt);
        if !ctx.wants_keyboard_input() && ctx.input(|i| i.key_pressed(egui::Key::Space)) {
            self.game.flick(0.7, None);
        }
        if !ctx.wants_keyboard_input() && ctx.input(|i| i.key_pressed(egui::Key::B)) {
            apply_brake_stop(&mut self.game.physics);
        }
        if let Some(earned) = self.game.tick(f64::from(dt), now_ms()) {
            self.note = format!("Earned: {earned}");
        }
        self.since_save += dt;
        if self.since_save > 12.0 {
            self.save_now();
        }
        egui::TopBottomPanel::top("currencies").show(ctx, |ui| {
            ui.horizontal_wrapped(|ui| {
                for (key, name) in [("spinPoints", "SP"), ("researchData", "RD"), ("materials", "MAT"), ("revolutions", "REV"), ("prestigeTokens", "PT")] {
                    ui.label(RichText::new(format!("{name} {}", format_num(number(&self.game.save["currencies"][key])))).size(18.0).strong());
                    ui.add_space(14.0);
                }
                ui.label(&self.note);
            });
        });
        egui::TopBottomPanel::bottom("controls").show(ctx, |ui| {
            let p = &self.game.physics;
            ui.label(format!("RPM {}    Grade {:?}    Time {}", format_num(p.rpm), p.spin_quality, format_duration(p.current_spin_time)));
            ui.horizontal_wrapped(|ui| {
                if ui.button("Spin (Space)").clicked() {
                    self.game.flick(0.7, None);
                }
                if ui.button("Brake (B)").clicked() {
                    apply_brake_stop(&mut self.game.physics);
                }
                for t in &CONTENT.techniques {
                    if ui.selectable_label(self.game.save["activeTechnique"] == t.id.as_str(), &t.name).clicked() {
                        self.game.set_technique(&t.id);
                    }
                }
            });
        });
        egui::SidePanel::right("panels").default_width(480.0).min_width(360.0).show(ctx, |ui| {
            ui.horizontal_wrapped(|ui| {
                for (tab, name) in TABS {
                    if ui.selectable_value(&mut self.tab, tab, name).clicked() {
                        self.confirm_prestige = false;
                    }
                }
            });
            ui.separator();
            egui::ScrollArea::vertical().id_salt(self.tab as u8).auto_shrink(false).show(ui, |ui| self.panel(ui));
        });
        egui::CentralPanel::default().show(ctx, |ui| self.spinner(ui));
        ctx.request_repaint();
    }

    fn on_exit(&mut self, _gl: Option<&eframe::glow::Context>) {
        self.save_now();
    }
}

impl App {
    fn save_now(&mut self) {
        self.since_save = 0.0;
        if self.can_save {
            if let Err(e) = store(&self.game) {
                self.note = format!("Could not save: {e}");
            }
        }
    }
}

fn main() -> eframe::Result {
    let (game, can_save, note) = load();
    let app = App { game, can_save, note, tab: Tab::Bearings, since_save: 0.0, drag: None, confirm_prestige: false, import_box: String::new() };
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default().with_inner_size([1150.0, 720.0]),
        ..Default::default()
    };
    eframe::run_native("Infinite Spin", options, Box::new(|cc| {
        cc.egui_ctx.set_theme(egui::Theme::Dark);
        Ok(Box::new(app))
    }))
}
