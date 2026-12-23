# Rust port

`spinner-game` is the game logic from `src/game`: data tables, stats, physics, economy,
saves and number formatting. The web app is unchanged and does not use it yet.

    cargo run --release   # desktop game
    cargo test

After changing the TypeScript tables or rules, regenerate the data and reference outputs:

    for f in data fixtures; do
      npx esbuild tools/export-rust-$f.ts --bundle --platform=node --format=esm --outfile=/tmp/$f.mjs && node /tmp/$f.mjs
    done

## Full Rust port: status

Done: game logic, saves, a basic 2D desktop window (`crates/spinner-app`).

Not ported yet:

- 3D scene, spinner models, textures, cutscene, graphics settings
- Audio
- Menus and panels (research, prestige, calibration, maintenance, stats, save import/export)

## Two logic crates

- `spinner-core`: merged from the `rust-port` branch (commit 9c9802e). Before `cargo test --workspace`,
  run `npm run export:rust-catalog`.
- `spinner-game`: drives the desktop app. Moving the app onto `spinner-core` is still to do.
