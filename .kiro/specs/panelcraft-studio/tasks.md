# Tasks: PanelCraft Studio

Each milestone ends with type-check, unit tests, build and browser workflows passing, then a push.

## Milestone 0 — restore the existing app
- [x] 0.1 Add `elements` to panel creation and duplication paths
- [x] 0.2 Type-check, 18 unit tests, build, Playwright workflow pass
- [x] 0.3 Capture v1 demo / v2 uploaded-art fixtures and the legacy layout oracle
- [x] 0.4 Steering docs and this spec

## Milestone 1 — character reuse and provider qualification
- [x] 1.1 Schema v3: chapters, scenes, character library (references, variants, drafts), named props, layer trees; migration v1/v2 → v3 checked against the oracle
- [x] 1.2 App shell: Write / Draw / Publish workspaces, docked panels, light and dark themes
- [x] 1.3 Character Library: create from layers, crop or import; sheet; Cast drawer; summon into another chapter; persistence and reopen
- [x] 1.4 AI service: sessions, challenge, jobs, quotas, test provider, OpenAI-compatible adapter, capability contract, smoke/evaluation script
- [ ] 1.5 Run `ai:smoke` against a live provider and get artist approval (needs deployment credentials)

## Milestone 2 — document and artwork engine
- [x] 2.1 Render plan + worker compositor + tiled raster store, viewport zoom/pan
- [x] 2.2 Brush engine, pressure, smoothing, presets, stroke undo, layer tree operations
- [x] 2.3 Selections, magic wand, clipboard, transforms, fill, gradients, screentones, eyedropper
- [x] 2.4 Raster masks, adjustment layers, effects, vector shapes

## Milestone 3 — full creative workflow
- [x] 3.1 Lettering layers, styles, tails, transcript (script export)
- [x] 3.2 Create character from layers (snapshot), linked crop/flip, independent copy, storyboard templates
- [x] 3.3 Variation studio, mannequin, masks, draft tray, review, approval actions, scoped replacement
- [x] 3.4 Scene-scoped continuity with named props; AI script suggestions as proposed edits

## Milestone 4 — publication and interchange
- [x] 4.1 Reader, webtoon strips, print layout editor
- [x] 4.2 Paged export, PDF, preflight
- [x] 4.3 PSD import/export and compatibility matrix (psd-tools)
- [x] 4.4 Archive v3 with tiles, offline service worker

## Milestone 5 — release
- [x] 5.1 Quota concurrency tests, Docker image and compose file
- [x] 5.2 Browser coverage for the full character workflow, clean-profile restore, offline relaunch
- [x] 5.3 Performance measurements on a 100-panel project and a painted 4096 px panel
- [x] 5.4 Documentation, demo script, Kiro write-up
- [ ] 5.5 Verify in desktop Edge and with a physical pen tablet (pressure was tested with synthetic events only)
- [ ] 5.6 Record the demo video against a deployment with a qualified provider
