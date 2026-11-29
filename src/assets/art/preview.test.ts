// Dev-only: writes an HTML contact sheet of the generated art when PREVIEW=1.
import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { DEMO_CAST } from './cast';
import { bodySvg, BODY_NECK, EXPRESSIONS, HEAD_NECK, headSvg, POSES } from './characters';

it.skipIf(!process.env.PREVIEW)('writes the art preview', async () => {
  mkdirSync('/tmp/pc-preview', { recursive: true });
  const enc = (s: string) => `data:image/svg+xml;base64,${Buffer.from(s).toString('base64')}`;
  let html = '<html><body style="margin:0;background:#fff8f0;font-family:sans-serif">';
  for (const [k, d] of Object.entries(DEMO_CAST)) {
    html += `<div style="display:flex;align-items:flex-end;gap:4px;padding:4px;border-bottom:1px solid #ccc"><b style="width:60px">${k}</b>`;
    for (const pose of POSES) {
      const b = bodySvg(d, pose, `${k}-${pose}`);
      for (const e of pose === 'standing' ? (['neutral', 'smile'] as const) : (['angry', 'powered'] as const)) {
        const h = headSvg(d, e, `${k}-${e}`);
        html += `<div style="position:relative;width:300px;height:520px"><img src="${enc(b.svg)}" style="position:absolute;left:0;top:100px;width:300px;height:420px"><img src="${enc(h)}" style="position:absolute;left:${BODY_NECK.x - HEAD_NECK.x}px;top:${100 + BODY_NECK.y - HEAD_NECK.y}px;width:140px;height:160px"></div>`;
      }
    }
    html += '</div><div style="display:flex;gap:2px;padding:4px">';
    for (const e of EXPRESSIONS) html += `<img src="${enc(headSvg(d, e, `${k}-x-${e}`))}" style="width:210px;height:240px">`;
    html += '</div>';
  }
  writeFileSync('/tmp/pc-preview/index.html', html + '</body></html>');
});
