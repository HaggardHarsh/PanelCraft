// Generates the legacy migration fixtures and render oracle.
// Run once with: GEN_FIXTURES=1 npx vitest --run src/fixtures/generate.test.ts
// The generated files are committed; later schema versions must migrate them and reproduce the oracle.
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { describe, it } from 'vitest';
import { createDemoProject, loadBuiltins } from '../assets/builtin';
import { executeCommand, type Command } from '../domain/commands';
import { panelOrder, resolvePanel } from '../domain/resolve';
import type { Project } from '../domain/types';
import { sha256Hex } from '../persistence/hash';
import { buildRenderLayout, type TextMetrics } from '../render/layout';

/** Deterministic metrics so the oracle does not depend on a browser font engine. */
export const FIXTURE_METRICS: TextMetrics = { measure: (t, size) => t.length * size * 0.5 };

function crc32(buf: Uint8Array) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

/** Minimal valid RGBA PNG. */
export function makePng(w: number, h: number, px: (x: number, y: number) => [number, number, number, number]): Uint8Array {
  const raw = new Uint8Array((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) raw.set(px(x, y), y * (w * 4 + 1) + 1 + x * 4);
  }
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length);
    out.set(new TextEncoder().encode(type), 4);
    out.set(data, 8);
    dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w);
  dv.setUint32(4, h);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())];
  const total = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) total.set(p, (o += p.length) - p.length);
  return total;
}

const toV1 = (p: Project) => ({
  ...p,
  schemaVersion: 1,
  panels: Object.fromEntries(Object.entries(p.panels).map(([k, v]) => [k, (({ elements: _e, ...rest }) => rest)(v)])),
});

function oracle(p: Project) {
  return panelOrder(p).map((panel) => buildRenderLayout(resolvePanel(p, panel.id), p, FIXTURE_METRICS));
}

describe.runIf(process.env.GEN_FIXTURES)('generate fixtures', () => {
  it('writes v1 demo and v2 uploaded-art fixtures with layout oracles', async () => {
    const b = await loadBuiltins();
    const dir = new URL('../../fixtures/', import.meta.url).pathname;
    mkdirSync(dir, { recursive: true });

    const demo = createDemoProject(b);
    writeFileSync(`${dir}v1-demo.project.json`, JSON.stringify(toV1(demo), null, 1));
    writeFileSync(`${dir}v1-demo.layout.json`, JSON.stringify(oracle(demo), null, 1));

    let p = createDemoProject(b);
    p = { ...p, title: 'Uploaded art fixture' };
    const figure = makePng(96, 160, (x, y) => {
      const inside = (x - 48) ** 2 / 40 ** 2 + (y - 80) ** 2 / 76 ** 2 < 1;
      return inside ? [40 + x, 90, 160 - y / 2, 255] : [0, 0, 0, 0];
    });
    const bg = makePng(80, 60, (x, y) => [30 + x * 2, 60 + y, 120, 255]);
    const figHash = await sha256Hex(figure);
    const bgHash = await sha256Hex(bg);
    const panels = panelOrder(p);
    const mira = panels[0].characters.find((c) => c.characterId === 'char_mira')!;
    const cmds: Command[] = [
      { type: 'registerAsset', meta: { hash: figHash, role: 'complete', mime: 'image/png', width: 96, height: 160, name: 'Mira traveler', provenance: 'Uploaded by the author', facing: 'right', anchors: { feet: { x: 48, y: 156 }, hand: { x: 80, y: 90 } } } },
      { type: 'setCharacterArt', characterId: 'char_mira', slot: { kind: 'complete', look: { outfit: 'traveler', pose: 'standing', expression: 'neutral' } }, asset: figHash },
      { type: 'setLookOverride', panelId: panels[0].id, instanceId: mira.id, field: 'expression', value: 'neutral' },
      { type: 'setLookOverride', panelId: panels[0].id, instanceId: mira.id, field: 'outfit', value: 'traveler' },
      { type: 'registerAsset', meta: { hash: bgHash, role: 'element', mime: 'image/png', width: 80, height: 60, name: 'Crate', provenance: 'Uploaded by the author', anchors: {} } },
    ];
    for (const c of cmds) {
      const r = executeCommand(p, c);
      if (!r.ok) throw new Error(r.error);
      p = r.project;
    }
    p = {
      ...p,
      panels: {
        ...p.panels,
        [panels[2].id]: {
          ...p.panels[panels[2].id],
          elements: [{ id: 'el_fixture_crate', asset: bgHash, name: 'Crate', x: 640, y: 520, scale: 1.5, rotation: 8, flipX: true, opacity: 0.9, hidden: false, locked: false, front: false }],
        },
      },
    };
    writeFileSync(`${dir}v2-uploaded.project.json`, JSON.stringify(p, null, 1));
    writeFileSync(`${dir}v2-uploaded.layout.json`, JSON.stringify(oracle(p), null, 1));
    writeFileSync(
      `${dir}v2-uploaded.assets.json`,
      JSON.stringify({ [figHash]: Buffer.from(figure).toString('base64'), [bgHash]: Buffer.from(bg).toString('base64') }, null, 1),
    );
  });
});
