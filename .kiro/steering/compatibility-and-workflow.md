---
inclusion: always
---

# Compatibility and workflow

## Formats
- `.panelcraft` (ZIP) is authoritative for interchange: `manifest.json`, `project.json`, `assets/<sha256>.<ext>`, `tiles/<sha256>.pct`, `script.txt`. Import validates schema, versions, hashes, references, dimensions and actual expanded size before anything is stored, then imports under a new project ID.
- Older schema versions migrate forward in memory (`migrate()`); future versions are rejected without touching stored projects. Fixtures in `fixtures/` must keep migrating and reproduce `fixtures/*.layout.json`.
- PSD is 8-bit RGB only, via the isolated adapter in `src/interchange/psd.ts`. Linked characters, shapes and lettering export as named raster layers.

## AI
- AI runs only through the same-origin service in `server/`. The browser never holds provider credentials.
- Show the exact excerpt and images before sending. Never send the whole project or library implicitly.
- Results become drafts or proposed edits; document changes are applied only through commands after author approval.
- Capabilities are enabled only when listed as verified in the server's capability report.

## Commands
- `npm run typecheck`, `npm test` (Vitest), `npm run build`, `npm run e2e` (Playwright; needs `npx vite preview --port 4173`), `npm run server` (AI service).
- Push to `origin main` only at milestone boundaries (target 20–30 pushes for the whole build). Never force-push.
