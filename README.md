# PanelCraft

A local-first comic editor. You type or paste a conversation and it becomes comic panels. Each bubble, pose, outfit and prop stays separately editable. The idea comes from Microsoft Comic Chat (1996), with one addition: you can revise the comic without losing your earlier choices.

## Run

```bash
npm install
npm run dev          # http://localhost:5173
```

Other commands:

| Command | Purpose |
|---|---|
| `npm run build` | Type-check and produce the static build in `dist/` |
| `npm run preview` | Serve the built app locally |
| `npm test` | Domain unit tests (Vitest) |
| `npm run e2e` | Browser workflow tests (Playwright, Chromium; run `npm run build` first) |

The app needs Node 22 (see `.nvmrc`). It is built for desktop Chrome or Edge with a window at least 1024 px wide. The reader view works at phone widths.

## Structure

```
src/
  domain/       Document types, Zod schema + reference checks, commands, inheritance,
                continuity, undo history. No UI, storage or AI dependencies.
  script/       Plain-text script parser, speaker mapping, script printer.
  assets/       Original modular artwork (SVG): 2 characters × 4 heads + 4 bodies,
                station background, letter. Demo project built from domain commands.
  render/       Shared PanelRenderLayout (camera, transforms, wrapped lettering,
                bubble paths, overflow); Canvas PNG export.
  persistence/  IndexedDB via Dexie (autosave, tab-conflict tokens, error log),
                upload validation, .panelcraft ZIP archives.
  app/          Editor store (commands → history → autosave queue), layouts hook, App shell.
  ui/           Library, Editor (script | panel | inspector), dialogs, reader, SVG renderer.
e2e/            Playwright end-to-end workflow.
```

All edits go through `executeCommand(project, command)`. Each command is validated, advances the revision by one, and records one undo step. Consecutive typing in one field is merged into a single undo step if the pauses are under 1 s. The SVG editor, the reader and the PNG export all draw from the same `PanelRenderLayout`.

## Values chosen for the spec's open questions

| Question | Value |
|---|---|
| Typing group interval | 1000 ms |
| Minimum lettering size | 18 px (tries 24 → 18 before reporting overflow) |
| Position bounds | −400…1200 scene units |
| Scale bounds | 0.25…3 |
| Arrow-key nudge | 10 units; Shift+arrow: 1 |
| Duplicating a panel | Does not copy its continuity events |
| "Crowded" | Two bubbles overlap |
| Redo | Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y |
| Deleting the last panel | Allowed (the editor shows its empty state) |

## Known deviations from the requirements

- Character instances and bubbles are stored as ID-keyed arrays inside each panel, not as top-level entity maps.
- There is one prop slot per panel, so the "duplicate visible letter" warning can never trigger and is not implemented.
- Built-in artwork is SVG. Uploads accept only PNG, JPEG and WebP. Portable files may contain SVG so that the built-in art travels with the project.
