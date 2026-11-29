---
inclusion: fileMatch
fileMatchPattern: 'src/render/**'
---

# Rendering conventions

- Panel space is 800 units wide; panel height is 400–1200 units. Scene (artwork staging) space is 800 × 600 units, mapped into panel space by the panel camera (framing).
- Raster surfaces use `project.canvas.density` pixels per unit (default 2, so an 800-unit panel is 1600 px). The native raster surface is capped at 8192 × 8192 px.
- Raster layers are sparse 256 × 256 sRGB tiles keyed `"tx,ty"`, stored as content-hashed deflated RGBA (`.pct` blobs). Editing writes new tiles (copy-on-write).
- `buildRenderPlan(project, panelId, metrics)` is the only producer of draw instructions. The editor viewport, thumbnails, reader, webtoon/print export and PSD export all consume a render plan. Do not add a second layout path.
- Lettering is laid out once (measured line breaks, positions, font size) inside the plan; renderers only draw positioned lines.
- Layer compositing order: group children bottom → top; within a layer: pixels → raster mask → effects (stroke, shadow behind) → clipping to base → opacity/blend into parent. Adjustment layers filter the group composite beneath them.
- Effects that sample neighbours (blur, stroke, shadow) expand any dirty rectangle by their radius before recompositing.
- `src/legacy/` is a frozen copy of the v1/v2 resolver and layout. It is the migration oracle; do not edit it.
