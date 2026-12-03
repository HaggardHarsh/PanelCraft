# How Kiro was used

## Specs

- `.kiro/specs/panelcraft-comic-editor/`: the first spec, for a single-scene, AI-free release. Kept as history and marked superseded.
- `.kiro/specs/panelcraft-studio/`: requirements (R1–R9) and milestone tasks for the full Studio. Each milestone ended with type-check, unit tests, build and browser workflows passing before a push.

## Steering

- `domain-invariants.md` (always included): stable IDs, single source of dialogue text, one command = one undo step, revision rules for async work, immutable character versions, drafts never rendered, pinned placements, content-addressed blobs.
- `rendering-conventions.md` (included for `src/render/**`): panel and scene units, tile format, the single render-plan rule, layer compositing order, the frozen legacy oracle.
- `compatibility-and-workflow.md` (always included): archive and PSD format rules, the AI rules (show before sending, results are drafts, verified capabilities only), commands, and the push policy.

## Hooks

- `domain-tests-on-save.json`: when a file in `src/domain`, `src/render` or `src/publish` is saved, runs the domain, migration-oracle and paging unit tests, so a broken invariant shows up immediately.
- `typecheck-after-task.json`: after a spec task is marked complete, type-checks the browser app and the AI service.

## Verification as part of the loop

- **Migration oracle.** The v1/v2 resolver and layout were frozen in `src/legacy/` and captured as fixtures before the schema changed. `domain.test.ts` checks that migrated projects reproduce the legacy camera, art matrices and lettering exactly.
- **Browser workflows** (`e2e/`) run the real UI: paste → stage → edit → continuity → undo; draw → create character → summon in chapter 2 → reload; the AI character flow through the real service with a deterministic test provider, covering stale targets, opaque drafts, duplicate submits, quota failures and offline reuse; strips, PDF, archive restore in a clean profile; offline relaunch; PSD export checked with psd-tools.
- **Service tests** (`server/app.test.ts`): atomic quota and cap reservation under concurrency, idempotency, the kill switch, no retry after ambiguous failures, cancellation and expiry, ownership.
- **Measured performance** with the hardware recorded (`docs/performance.md`). A slow stroke path at 4096 px was found and fixed from the measurement (5.1 s → 1.6 s).

## Bugs found by running the app, not by reading code

- The first Studio build left new panels unselected when an empty scene got its first panel.
- The built-in modular cast offered no references to the Variation Studio, so modular variants are now composited on demand.
- Approving a draft with "place now" failed on an intermediate look combination, so look changes now apply atomically (`setLook`).
- A draft approved as a "new version" could inherit the wrong look, so versions now keep their lineage's look.
