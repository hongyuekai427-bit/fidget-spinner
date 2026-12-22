# Rust port

`spinner-core` is the game logic from `src/game`: data tables, stats, physics, economy,
saves and number formatting. The web app is unchanged and does not use it yet.

    cargo test

After changing the TypeScript tables or rules, regenerate the data and reference outputs:

    for f in data fixtures; do
      npx esbuild tools/export-rust-$f.ts --bundle --platform=node --format=esm --outfile=/tmp/$f.mjs && node /tmp/$f.mjs
    done

## Not ported yet

- 3D scene, spinner models, textures, cutscene, graphics settings
- Audio
- React UI, including rules that live in components (`App.tsx` and panels)
