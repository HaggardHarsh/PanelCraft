# Tasks: PanelCraft Studio

Each milestone ends with type-check, unit tests, build and browser workflow passing, then one push.

## Milestone 0 — restore the existing app
- [x] 0.1 Add `elements` to panel creation and duplication paths
- [x] 0.2 Type-check, 18 unit tests, build, Playwright workflow pass
- [x] 0.3 Capture v1 demo / v2 uploaded-art fixtures and the legacy layout oracle
- [x] 0.4 Steering docs and this spec

## Milestone 1 — character reuse and provider qualification
- [ ] 1.1 Schema v3: chapters, scenes, character library (references, variants, drafts), named props, layer trees; migration v1/v2 → v3 checked against the oracle
- [ ] 1.2 App shell: Write / Draw / Publish workspaces, docked panels, light and dark themes
- [ ] 1.3 Character Library: create from import or panel crop, sheet, Cast drawer, summon into another chapter, persistence and reopen
- [ ] 1.4 AI service skeleton: sessions, challenge, jobs, quotas, test provider, OpenAI-compatible adapter, capability contract and smoke/evaluation script

## Milestone 2 — document and artwork engine
- [ ] 2.1 Render plan + worker compositor + tiled raster store, viewport zoom/pan
- [ ] 2.2 Brush engine, pressure, smoothing, presets, stroke undo, layer tree operations
- [ ] 2.3 Selections, magic wand, clipboard, transforms, fill, gradients, screentones, eyedropper
- [ ] 2.4 Raster masks, adjustment layers, effects, vector shapes

## Milestone 3 — full creative workflow
- [ ] 3.1 Lettering layers, styles, tails, transcript
- [ ] 3.2 Create character from layers (snapshot), linked crop/flip, independent copy, storyboard templates
- [ ] 3.3 Variation studio, mannequin, masks, draft tray, review, approval actions, scoped replacement
- [ ] 3.4 Scene-scoped continuity with named props; AI script suggestions as proposed edits

## Milestone 4 — publication and interchange
- [ ] 4.1 Reader, webtoon strips, print layout editor
- [ ] 4.2 Paged export, PDF, preflight
- [ ] 4.3 PSD import/export and compatibility matrix
- [ ] 4.4 Archive v3 with tiles, offline service worker

## Milestone 5 — release
- [ ] 5.1 Quota concurrency, live endpoint checks, Docker
- [ ] 5.2 Browser coverage for the full character workflow, clean-profile restore
- [ ] 5.3 Performance measurements on a 100-panel project and a painted 4096 px panel
- [ ] 5.4 Documentation, demo script, Kiro write-up
