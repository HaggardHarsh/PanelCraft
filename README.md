# PanelCraft Studio

A comic and webtoon editor for independent creators. You write, stage, draw, letter, revise and publish multi-chapter comics in the browser, and your comics and character libraries stay on your device.

## Built for Kiroween 2026

PanelCraft Studio is an entry for **Kiroween 2026**, the Kiro hackathon. It was built with [Kiro](https://kiro.dev): the requirements and milestone tasks are Kiro specs, project rules are steering files, and hooks run the checks. Everything is in [`.kiro/`](.kiro), and [docs/kiro.md](docs/kiro.md) explains how each part was used.

**Inspiration: [Microsoft Comic Chat](https://github.com/microsoft/comic-chat) (1996).** Comic Chat turned typed chat conversations into comic strips: each person got a character, and their messages appeared as speech balloons in automatically composed panels. It disappeared with the chat clients it lived in. PanelCraft resurrects that idea for today's comic, manga and webtoon creators: paste a script or a novel passage and your saved cast is staged in panels with editable balloons. Speakers you have not drawn yet get a stand-in figure (seven expressions, two poses) that you can replace later. Unlike Comic Chat, everything stays revisable afterwards: every panel can be drawn over, re-lettered, rearranged and published for print or webtoon platforms. PanelCraft has its own look and its own art, and uses none of Comic Chat's characters or artwork.

## What it does

**Draw your cast once. Tell their story in every chapter.** Draw a character in chapter one, save the original art and its layers to the Character Library, and summon that character in chapter eight. You can ask for a new pose or a changed feature drafted from your own references, then inspect it, paint over it, and decide whether it is used once, saved for later, or rolled out to selected panels.

**Starts blank, demos on request.** A new comic has no cast, no backdrop and no artwork. Finished examples live behind **Browse demos** on the home screen: five original webtoon-style episodes (school romance, action fantasy, romance fantasy, sports, cyberpunk) with bright backdrops, focus lines, impact bursts, petals, rain and system windows. Opening one creates a separate comic you can edit or delete.

**Real publishing formats.** New Comic offers 13 formats: manga print (JIS B5, A5, JIS B6; right-to-left, 3 mm bleed, 600 PPI), manga manuscript (JIS B4, A4), vertical episodes for WEBTOON CANVAS (800 px, slices ≤ 1,280 px) and Tapas (940 px, 10 MB check), manhua pages (1,600 × 2,400 px) and vertical scroll, US comic, A4, US Letter and custom sizes in mm, inches or pixels. Each starts blank or from a sample layout: splash, four-panel grid, six-panel, dialogue, action, five-frame or vertical episode opener; Add page inserts another layout later. The chosen output profile is saved with the project. Paged comics draw in **Draw on Page** (the whole page with bleed, trim, safe area and numbered frames) or **Draw Panel by Panel**; both edit the same layers and share one undo history.

**Open artwork catalog.** 132 human-made entries (35 backgrounds, 28 cast and creature kits, 25 weapons, 30 effects, 14 balloons and paper) under CC0, CC BY, CC BY-SA (marked as ShareAlike) or public domain, each with its creator, source, licence and hash. Inserted art carries its licence record into the comic, and exports include a credits file when attribution is required. See [docs/catalog.md](docs/catalog.md).

## Run

```bash
npm install
npm run dev                      # http://localhost:5173 (everything except AI)
# or, with the AI service:
cp .env.example .env             # add AI_SECRET and AI_API_KEY, then: npm run ai:smoke
npm run start:ai                 # builds, then serves app + AI on http://localhost:8787
```

AI is optional. Without the service, writing, drawing, lettering, the catalog and publishing all work, and the AI features say they are not set up. To put it online, see [docs/hosting-aws.md](docs/hosting-aws.md) (AWS Amplify, with an optional Lightsail container for AI).

### Trying the AI features with your own key

The hosted demo runs without AI. To try the AI features, run PanelCraft locally with your own key for any OpenAI-compatible API (OpenAI, OpenRouter, Together, Nebius Token Factory and others). One key is used for both text and images:

| Feature | Needs |
|---|---|
| **Adapt a novel excerpt** (prose → storyboard with cast and dialogue) | a text model |
| **Script suggestions** | a text model |
| **Generate image** (backdrops, props, panel art) | an image model |
| **Revise artwork** (masked edit of a region) | an image model with edits |
| **Character variations** (new pose or view from your references) | an image model with edits and reference images |

1. Install Node 22.18 or later, then:
   ```bash
   git clone https://github.com/HaggardHarsh/PanelCraft.git
   cd PanelCraft
   npm install
   cp .env.example .env
   ```
2. Edit `.env`. With an OpenAI key, two lines are enough:
   ```bash
   AI_SECRET=any-long-random-text        # e.g. output of: openssl rand -hex 32
   AI_API_KEY=your-key
   ```
   For another provider, also set its endpoint and model names. Meta Model API is tested with every feature:
   ```bash
   AI_BASE_URL=https://api.meta.ai/v1
   AI_TEXT_MODEL=muse-spark-1.3
   AI_IMAGE_MODEL=muse-image-1.0
   ```
   Other providers work the same way, e.g. `AI_BASE_URL=https://openrouter.ai/api/v1` with that provider's model names.
   If images come from a different provider than text, set `AI_IMAGE_BASE_URL` and `AI_IMAGE_API_KEY` as well.
3. Check the provider once: `npm run ai:smoke`. It sends a few short test requests (text, one generated image, one masked edit, three character poses) and ends with a list of which features are **ON** for your key. Every feature that passes is switched on, including character variations; a feature that fails stays off, so a misconfigured key never produces broken results. If your key or provider has no image model, the image features show **OFF** with the message *"Image generation is not available from your AI provider"*, and the app shows the same message in its image dialogs; the text features still work.
4. Start it: `npm run start:ai`, then open http://localhost:8787. In the editor: **Insert → Adapt a novel excerpt**, **Insert → Script suggestions (AI)**, **Generate image** above the canvas, **Revise artwork…** on a selected image, and **New variation…** on a character in the Cast panel.

Every AI image request returns 3 options to choose from, with any flat background removed automatically. Every AI result arrives as a draft or a proposed edit that you review before it changes your comic. The generated test images from step 3 are in `server/data/evaluation/index.html`.

The key stays in `.env` on your machine and only the local server uses it; the browser never sees it. Spending stops at `AI_DAILY_CAP_CENTS` and `AI_LIFETIME_CAP_CENTS` in `.env` ($5 and $20 by default). Details: [docs/ai-service.md](docs/ai-service.md).

Requires Node 22.18 or later (`.nvmrc`); the AI service runs its TypeScript directly with Node's built-in type stripping and SQLite. Authoring targets desktop Chrome and Edge with mouse and pen input; the reader works on phones. Light and dark themes follow the system and can be switched from the menu bar.

| Command | |
|---|---|
| `npm run typecheck` | Browser and server type checks |
| `npm test` | Domain, migration-oracle and AI-service unit tests (Vitest) |
| `npm run build` | Static build in `dist/` (includes the offline service worker) |
| `npm run e2e` | Browser workflows (Playwright). First run `npx vite preview --port 4173` |
| `npm run perf` | Performance measurement run → `docs/performance-results.json` |
| `npm run server` | AI service + static hosting (see [docs/ai-service.md](docs/ai-service.md)) |
| `npm run ai:smoke` | Provider qualification: switches on each AI feature that passes (`ai:approve` is only needed with `AI_REQUIRE_ARTIST_APPROVAL=1`) |

## Workspaces

- **Write:** chapter and scene navigator, structured script rows (dialogue, directions, captions, SFX) and paste with speaker mapping to your saved cast. Also storyboard templates, manual beat splitting, panel order and framing, and silent panels. Deleting a line or panel first shows which artwork goes with it.
- **Draw:** zoom, pan, guides and a layer tree. **Insert → Backdrop, effect or prop from the library** adds built-in original art: scene backdrops, panel effects (focus lines, speed lines, impact, glow, bokeh), overlays (petals, sparkles, rain, lightning, aura, energy slash, alarm), props and a creature. Pressure brushes (pencil, ink, soft, textured, eraser) with presets, plus fill, gradients, screentones and shapes. Selections: rectangle, ellipse, lasso and magic wand, with add/subtract, invert, feather, clipboard and transform. Layers support raster masks, clipping, 16 blend modes, adjustment layers (brightness/contrast, levels, curves, hue/saturation) and effects (stroke, shadow, blur). Lettering: add a caption, speech balloon or sound effect from **Add text**, the Insert menu, the panel's text list, or by clicking with the Text tool (K); type directly on the canvas (double-click any balloon); and change its look with one-click designs or font, size, colours, outline, corners and box controls. Dialogue can be speech, thought, whisper or shout, with tails that aim at the speaker. In page-based comics, **Add page** asks for a layout and shows a preview of each. The Cast drawer and the context inspector sit alongside.
- **Publish:** a vertical reader. Webtoon PNG/JPEG strips split between panels, with a preview of any in-panel cut. Print layouts with templates, margins, gutters, trim, bleed and crop marks. Paged PNG/JPEG and RGB PDF (TrimBox/BleedBox) with effective-PPI preflight. Layered 8-bit RGB PSD export and import.

## Character Library

- **Create** a character from selected layers (the editable layer snapshot is kept with the reference), a crop of the panel, or a PNG/JPEG/WebP file. Each character has a stable ID, immutable reference versions with named views, a sheet with traits to carry forward, and swatches.
- **Summon** from the Cast drawer: search, filter by pose, view, outfit and expression, and see the default and recent variants first. A placement is linked: moving, scaling, flipping or cropping it is panel-local, and it keeps the version it was placed with. "Edit as independent copy" turns it into a panel-only paint layer.
- **Vary** in the Variation Studio. *New pose or view* uses your references, a pose preset and a 2D mannequin (head, shoulders, elbows, wrists, hips, knees, ankles). *Change a feature* uses a painted mask, and pixels outside the mask are kept. *Combine* does both. The studio shows exactly what will be sent before sending.
- **Review** drafts next to the original and the guides, on a checkerboard and inside the panel. Pick one of the 3 options. You can also retry, edit the mask or guide, paint over, remove the background again, or discard. Approved art is cropped to the figure and sized like the other characters, so Scale works as usual. Approve as **Use in this panel**, **Save to Character Library** (new variant or new version, optionally placed now or made default), or **Replace in linked panels** for selected panels, a scene, a chapter or the whole project. Replacement shows what changes and what is kept, flags paint that may not line up, and undoes in one step.

## Architecture

```
src/domain/      Schema v4 types, Zod schema + reference checks, commands, resolver, migration (v1–v3 → v4)
src/legacy/      Frozen v1/v2 resolver and layout: the migration oracle (fixtures/*.layout.json)
src/render/      buildRenderPlan (the only layout path), worker compositor, tiles, exports
src/draw/        Brush engine, selections, raster operations
src/ai/          Wire protocol, client, pose guides, masked compositing, draft runner
src/publish/     Print layout, paged export, PDF
src/interchange/ PSD adapter (ag-psd)
src/persistence/ IndexedDB (Dexie), reload snapshot, .panelcraft archives, upload validation
src/assets/      Blank project, generated art library (characters, backdrops, effects), demo comics
src/ui/          Studio shell, workspaces, Cast drawer, Variation Studio, dialogs
server/          Same-origin AI service (node:sqlite), providers, qualification script
.kiro/           Specs (requirements, tasks), steering (domain invariants, rendering, compatibility) and hooks
```

Saving: edits autosave after 500 ms, saves run one after another, and Ctrl/Cmd+S reports the real result. When the page is reloaded or closed, the unsaved document is also kept in a synchronous snapshot that is applied on the next open if it builds on the stored version; new artwork is written to IndexedDB as soon as it exists. A reloaded tab returns to the comic it had open.

Every document change is a validated command that advances the revision by exactly one and is one undo step. Strokes commit on pointer-up. Undo restores content but advances the revision, so stale previews and stale AI targets are refused rather than misapplied. Raster art is stored as sparse 256 × 256 content-hashed tiles (copy-on-write). The editor, thumbnails, reader, strips, print, PDF and PSD all draw from the same render plan.

## Documentation

- [docs/ai-service.md](docs/ai-service.md): configuration, quotas, safety rules, provider qualification
- [docs/psd-compatibility.md](docs/psd-compatibility.md): PSD matrix verified with psd-tools
- [docs/performance.md](docs/performance.md): measured results and hardware
- [docs/catalog.md](docs/catalog.md): open artwork catalog, sources and licences
- [docs/demo.md](docs/demo.md): submission demo script
- [docs/kiro.md](docs/kiro.md): how Kiro was used
- [docs/hosting-aws.md](docs/hosting-aws.md): hosting on AWS Amplify (and Lightsail for AI), with costs

## Licences

The code is released under the [MIT License](LICENSE). Catalog artwork keeps its own licence per entry (CC0, CC BY, CC BY-SA or public domain); see [docs/catalog.md](docs/catalog.md).

Built-in character, background, effect and prop art is original PanelCraft artwork, generated as SVG in `src/assets/art/` (style-inspired by webtoons; no existing characters are copied). Fonts: Comic Neue, Bangers and Patrick Hand (SIL Open Font License, see `public/licenses/`).
