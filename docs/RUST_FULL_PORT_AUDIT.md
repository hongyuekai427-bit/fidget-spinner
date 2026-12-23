# Rust Full-Port Runtime Integration Audit

Audit baseline: `9bd769cee2e530a65ed82030ebf16840a57fb544` (`full-port`)  
Validation: GitHub Actions runs [#347](https://github.com/hongyuekai427-bit/fidget-spinner/actions/runs/51343264881) and [#348](https://github.com/hongyuekai427-bit/fidget-spinner/actions/runs/51343279135) both completed successfully, including the Linux validation and native Windows build.

## Executive finding

The Rust core contains implementations for most of the deterministic gameplay rules, but the live browser game is **not yet running those implementations**. `src/App.tsx` and the UI panels still import and call the TypeScript gameplay functions. The WebAssembly module exposes a shared `process_json` entry point, but the shared dispatcher currently routes only a subset of the implemented Rust operations.

The next task is therefore not a renderer rewrite. It is to complete the Rust operation boundary, prove parity at that boundary, and then route the existing TypeScript host through WebAssembly while preserving React, Three.js, audio, cutscenes, local storage, and the current render loop.

## Already implemented and reachable through the shared JSON dispatcher

| Area | Dispatcher operation |
|---|---|
| Physics simulation | `step`, `manualSpin`, `brake` |
| Save payload handling | `normalizeSave`, `encodeSave`, `checksum` |
| Effective stats | `computeEffectiveStats` |
| Progression helpers | `unlockCategoryContent`, `unlockAllContent`, `equipBestLoadout` |

The dispatcher is exported to WebAssembly through `wasm_api::process_json`, so these operations already share one JSON boundary.

## Implemented in Rust, but not yet reachable through the dispatcher

The following Rust modules contain rule implementations, but `crates/spinner-core/src/api.rs` does not currently route them:

| Area | Existing Rust operations needing dispatcher coverage |
|---|---|
| Upgrade rules | cost, tier unlock cost, unlock checks, tier unlock purchase, level purchase, bulk node purchase |
| Prestige | upgrade cost, eligibility, purchase, prestige reset |
| Research | eligibility and purchase |
| Engineering | calibration cost/purchase, tuning unlock/selection |
| Equipment upgrades | cost, eligibility, purchase |
| Equipment manufacturing | requirements, eligibility, individual and bulk manufacture |
| Evolution manufacturing | individual and bulk purchase |
| Material manufacturing | requirements, eligibility, individual and bulk manufacture |
| Maintenance | cost and repair purchase |
| Revolution economy | fixed revolution reward |
| Challenges and milestones | evaluation and reward/state updates |

This is the main gap between “Rust code exists” and “the browser can use Rust for all gameplay rules.”

## Browser-host integration findings

- `src/App.tsx` still imports the TypeScript physics/gameplay module for physics stepping, manual spin, braking, effective stats, upgrades, prestige, maintenance, bulk purchases, progression, and reward evaluation.
- `EquipmentPanel.tsx` still calls TypeScript equipment-upgrade and equipment-manufacturing eligibility helpers.
- `UpgradeLabPanel.tsx` still calls TypeScript upgrade and material-manufacturing eligibility helpers.
- `ResearchPrestigePanels.tsx` still calls TypeScript prestige eligibility helpers.
- `EngineeringPanel.tsx` still uses TypeScript catalog helpers and formatting.
- No browser-side WASM loader/adapter is currently wired into the application entry path.
- The existing renderer, scene construction, PBR, audio, cutscenes, and presentation code should remain host-side. They are not targets for Rust migration.

## TypeScript code that should remain host-side

These responsibilities depend on browser/UI behavior or are presentation-oriented and should not be moved merely for the sake of a full port:

- React state, refs, event handlers, panels, and UI previews.
- Three.js scene lifecycle, renderer, camera, materials, PBR texture handling, and render scheduling.
- Audio engine and browser audio unlock behavior.
- Cutscene sequencing and visual mapping.
- LocalStorage access, browser file import/export, and UI save-status feedback. Rust should own deterministic payload normalization/encoding/checksum; TypeScript should continue to own browser storage and file APIs.
- Formatting helpers and display-only summaries.
- Static catalog definitions can remain authored in TypeScript and exported into the canonical Rust catalog; do not duplicate item metadata in Rust.

## Recommended implementation sequence

1. **Complete dispatcher coverage.** Add typed request handling and stable JSON results for the already-implemented Rust rule modules. Preserve the TypeScript-visible behavior and avoid moving host-side side effects into Rust.
2. **Add dispatcher-level parity harnesses.** Run representative and boundary scenarios through TypeScript and Rust using the same catalog/save inputs. Compare mutated save state, currencies, eligibility, purchase results, and timestamps.
3. **Build the browser WASM adapter.** Initialize the generated WASM module once, expose typed wrappers for the shared JSON dispatcher, handle initialization failure explicitly, and keep the UI responsive during loading.
4. **Switch one subsystem at a time.** Start with deterministic rule calls that do not run every animation frame; then switch physics stepping/manual spin/brake only after the adapter is stable and frame-loop overhead is measured.
5. **Retire TypeScript gameplay implementations only after parity and runtime tests pass.** Keep the TypeScript host and rendering loop intact.

## Acceptance criteria for calling the full port complete

- The active browser game invokes the Rust WASM core for every agreed deterministic gameplay subsystem.
- TypeScript/Rust differential tests cover all migrated operations, including invalid inputs and boundary conditions.
- Existing saves remain readable and writable without schema or checksum regressions.
- The Three.js renderer and its existing loop remain intact.
- No user-facing gameplay feature is silently removed.
- Production build and browser smoke tests pass, in addition to native Rust and WASM CI validation.
- `main` remains untouched until the user explicitly authorizes deployment/merge.
