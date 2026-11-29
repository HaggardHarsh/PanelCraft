# Requirements: PanelCraft Studio

Supersedes `.kiro/specs/panelcraft-comic-editor` (single-scene, AI-free release). Source brief: “PanelCraft Studio — full editor build prompt”.

## Introduction
PanelCraft Studio is a desktop-browser comic and webtoon editor for independent creators. Creators write, stage, draw, letter, revise and publish multi-chapter comics. The Character Library is the core feature: artwork drawn once is saved to the cast, summoned in any chapter, and varied with AI drafts that the artist reviews, paints over and approves. Typing or pasting dialogue stages the saved cast in panels with editable balloons (the Microsoft Comic Chat resurrection). The interface supports light and dark themes.

## Glossary
- **Character**: stable identity with sheet (name, notes, traits, swatches), references and variants.
- **Reference version**: immutable image (plus optional editable layer snapshot) with a named view.
- **Variant version**: immutable approved art for a pose/view/expression/outfit, with provenance; `lineageId` groups versions.
- **Draft**: unapproved result in the draft tray; never rendered in panels.
- **Linked placement**: character layer in a panel that stores the variant version it resolved to.
- **Render plan**: the single draw-instruction tree consumed by every renderer.

## Requirements

### R1 Baseline and migration
1. WHEN a v1 or v2 project is opened or imported, THE system SHALL migrate it to one chapter/one scene, preserving IDs, coordinates, looks, paint order, speakers and continuity.
2. THE migrated render SHALL match `fixtures/*.layout.json` for character, background, prop and lettering geometry.
3. IF a document declares a newer schema version, THEN THE importer SHALL reject it and change nothing.

### R2 Story structure (Write)
1. THE project SHALL hold ordered chapters → scenes → beats → panels with one panel per beat.
2. Paste/import SHALL preview beats, map speakers to library characters by ID, and stage those characters in new panels with balloons.
3. Script edits that remove lines with lettering or panels with artwork SHALL show a preview of what is removed before committing.
4. Storyboard templates SHALL create a set of beats with framings and panel heights in one command.

### R3 Character Library
1. Create Character SHALL accept selected layers, a crop of the current panel, or an imported PNG/JPEG/WebP; show exactly what will be saved; and keep an editable layer snapshot when drawn in PanelCraft.
2. Each character SHALL have a stable ID, an immutable first reference, named views, a sheet with traits, and swatches.
3. Editing a reference or variant SHALL create a new version; existing placements keep the version they resolved to.
4. The Cast drawer SHALL search by name, filter variants by pose/view/outfit/expression, list recent and default first, and insert into the selected panel.
5. Placement changes (position, scale, flip, crop) SHALL be panel-local and keep the link. “Edit as independent copy” SHALL create a detached panel-specific raster copy.
6. The library SHALL work offline and survive a portable round trip.

### R4 Variation studio and drafts
1. Modes: new pose/view (references + angle + preset + 2D mannequin with head, shoulders, elbows, wrists, hips, knees, ankles), change a feature (source + description + optional mask), combine.
2. Presets: standing, seated, running, reaching, crouching. Normalized joints, view and framing SHALL be saved with the draft.
3. Traits to preserve SHALL be sent as instructions and shown as a review checklist.
4. Masked edits SHALL keep source pixels outside the mask by compositing the returned patch.
5. Drafts SHALL record character ID, source reference version, inputs, request, pose guide, provider metadata and target-layer revision. A changed or deleted target SHALL never be silently redirected.
6. Review SHALL show original, guides and candidate side by side, on a checkerboard and in the panel, with Retry, Edit mask, Paint over, Discard and background masking.
7. Approval actions: Use in this panel; Save to Character Library (optionally place / make default); Replace in linked panels (selected, scene, chapter or project scope) with a preview of changes and exclusions, flags for paint that may no longer align, and one undoable command.

### R5 Draw
1. Zoom, pan, guides, layer tree, context inspector.
2. Brushes: pencil, ink, soft, textured, eraser with size, spacing, flow, opacity, pressure curve, smoothing, hardness and saved presets. One undo step per completed stroke; cancelled strokes discarded.
3. Eyedropper, bucket fill, gradients, vector shapes, screentones.
4. Selection: rectangle, ellipse, polygon lasso, magic wand (active or visible), add/subtract, invert, feather, clipboard, transform.
5. Layers: groups, images, linked characters, paint, shapes, lettering, adjustments; reorder, lock, alpha lock, opacity, blend modes, clipping, editable raster masks, copy rasterization.
6. Adjustments/effects: brightness/contrast, levels, curves, hue/saturation, blur, stroke, shadow.
7. Raster engine: worker-backed compositor, 256 × 256 tiles, dirty regions, bounded caches, copy-on-write, 8192 px native cap.

### R6 Lettering and continuity
1. Speech, thought, whisper, shout, caption and SFX layers with tails, reusable styles, wrapping, overflow checks and a transcript, on the shared layout path.
2. Named props and outfits as explicit facts with scene-scoped anchored events, Match story / Record intentional change with downstream preview; hidden or off-screen art is not a mismatch.

### R7 Publish
1. Vertical reader and webtoon PNG/JPEG strips (width, max height, quality, background), split between panels when possible with a preview of required cuts.
2. Print layouts (templates, margins, gutters, guides, trim, bleed) referencing the same panels; paged PNG/JPEG and RGB PDF with crop marks; default 300 PPI with effective resolution shown.
3. Preflight for missing assets, clipped lettering and low effective resolution. Batched, cancellable export from an immutable snapshot.
4. Layered 8-bit RGB PSD import/export (panel or page, ZIP for many) with preflight; reject imports that would drop visible art; 200 MiB file and 256 MiB decoded limits; published compatibility matrix.

### R8 Live AI service
1. Same-origin Node TypeScript service, one Docker image, SQLite volume; independent text and image endpoints/models.
2. Capabilities, create job, job status and cancel endpoints; signed anonymous sessions, ownership, size limits, idempotency keys, concurrency limit, expiry ≤ 24 h.
3. Quotas: 5 text and 2 image requests per session per UTC day, IP throttling, an abuse challenge, atomic cost reservation, lifetime and daily global caps, kill switch. No automatic retry after ambiguous failures. No prompts or images in logs.
4. Output validated against the requested operation; images staged as drafts, text as proposed edits.
5. A capability is enabled only after a real smoke test and the character evaluation set pass; otherwise it is reported unavailable and manual workflows remain.

### R9 Platform
1. Light and dark themes, following the system by default and switchable.
2. Offline reopening after first visit via a versioned service worker cache.
3. Multi-tab lost-update protection; in-memory work kept after save errors with an immediate backup.
