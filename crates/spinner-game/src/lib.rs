//! Rust port of the game logic in `src/game` (no rendering, audio or UI).

pub mod data;
pub mod economy;
pub mod format;
pub mod physics;
pub mod save;
pub mod session;
pub mod stats;
pub mod types;

pub use types::*;

/// JavaScript `Math.round` (halves go towards +infinity).
pub(crate) fn js_round(x: f64) -> f64 {
    let f = x.floor();
    if x - f >= 0.5 {
        f + 1.0
    } else {
        f
    }
}
