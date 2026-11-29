# Performance measurements

These are measurements, not guarantees. Run them on your own hardware with `npm run build`, `npx vite preview --port 4173`, then `npm run perf`. The run writes `docs/performance-results.json`.

## Latest run

| | |
|---|---|
| Date | 2026-11-29 |
| Hardware | AMD Ryzen 5 7535HS (12 threads), 15 GiB RAM |
| Browser | Chromium 159 (headless, Playwright) |

| Scenario | Result |
|---|---|
| Stage 50 panels from a pasted script (one command) | ~180 ms |
| 100-panel project: one keystroke in a dialogue row → next frame (median / p95 of 20) | 20.8 ms / ~25 ms |
| 100-panel project: export as webtoon PNG strips | 1.7 s |
| Painted panel at **4096 px** wide (density 5.12): one 40-segment stroke, from pointer-down to committed undo step (median of 8) | 1.6 s |

## Notes

- **Stroke time** covers Playwright replaying 40 pointer moves, loading the layer surface from tiles, compositing the stroke, re-encoding only the touched 256 px tiles and committing one command. Feedback while drawing is separate: the live overlay redraws only the dirty rectangle of each new dab, so the line follows the pen during the gesture.
- An earlier version recomposited the whole live overlay on every pointer move and took 5.1 s per stroke at 4096 px. The current dirty-rectangle preview and stroke-bounded compositing cut that to 1.6 s.
- The 4096 px surface is 4096 × 3072 for a 600-unit panel. The native raster limit is 8192 × 8192.
- The render worker keeps bounded caches: 384 MiB of decoded images, 192 MiB of colour tiles, 64 MiB of mask tiles, and 48 cached view surfaces for incremental redraws.

## Known limits to tune next

- The commit loads the whole layer surface from its tiles. Loading only the tiles under the stroke would cut commit time on very large panels further.
- Thumbnails re-render when a panel's content changes. Very large projects render them lazily as they scroll into view.
