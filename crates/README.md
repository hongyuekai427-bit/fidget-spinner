# Rust crates

- `spinner-core`: the game rules, shared by the web game (WebAssembly), native hosts and the desktop app.
- `spinner-app`: a flat 2D desktop game built on `spinner-core`.

## Desktop app

```
cargo run -p spinner-app --release
```

Space or drag to spin, B to brake, 1-5 for technique, U parts, M materials, E gear, V evolve.
It saves to `spinner-save.json` in the folder you run it from.

After changing `src/game/data`, run `bunx tsx tools/export-app-data.ts` and commit `crates/spinner-app/data`.

## Still to port to the desktop app

3D scene and models, textures, cutscene, graphics settings, audio, menus and panels,
prestige, research, engineering and maintenance screens.
