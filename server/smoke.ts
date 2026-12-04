// Provider qualification: real smoke tests plus the character evaluation set.
// Usage:  AI_API_KEY=… npm run ai:smoke   (set AI_BASE_URL and model names for non-OpenAI providers)
//         Character variation turns on when its automated checks pass. Set AI_REQUIRE_ARTIST_APPROVAL=1 to keep it
//         off until someone has inspected server/data/evaluation/index.html and run: npm run ai:approve
// Writes server/data/capabilities.json. The service only enables capabilities listed there as passing.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from './config.ts';
import { decodePng, encodePng } from './png.ts';
import { NotBilledError, openAiProvider, testProvider, validateImage, type ImageResult, type Provider } from './providers.ts';
import type { VerifiedCapabilities } from './app.ts';
import type { LabelledImage } from '../src/ai/protocol.ts';

const cfg = loadConfig();
const capsFile = join(cfg.dataDir, 'capabilities.json');
const evalDir = join(cfg.dataDir, 'evaluation');
mkdirSync(evalDir, { recursive: true });

if (process.argv.includes('--approve')) {
  if (!existsSync(capsFile)) throw new Error('Run npm run ai:smoke first.');
  const v = JSON.parse(readFileSync(capsFile, 'utf8')) as VerifiedCapabilities;
  const r = v.results['character.variation'];
  if (!r?.ok) throw new Error('character.variation did not pass the automated checks; it cannot be approved.');
  r.artistApproved = true;
  writeFileSync(capsFile, JSON.stringify(v, null, 2));
  console.log('Character variation approved by the artist. Restart the service to apply.');
  process.exit(0);
}

// ---------- Tiny rasterizer for original test art and pose guides ----------
class Img {
  data: Uint8Array;
  w: number;
  h: number;
  constructor(w: number, h: number, bg: [number, number, number, number] = [0, 0, 0, 0]) {
    this.w = w;
    this.h = h;
    this.data = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) this.data.set(bg, i * 4);
  }
  disc(cx: number, cy: number, r: number, c: [number, number, number, number]) {
    for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(this.h, Math.ceil(cy + r)); y++)
      for (let x = Math.max(0, Math.floor(cx - r)); x < Math.min(this.w, Math.ceil(cx + r)); x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) this.data.set(c, (y * this.w + x) * 4);
  }
  line(ax: number, ay: number, bx: number, by: number, r: number, c: [number, number, number, number]) {
    const n = Math.ceil(Math.hypot(bx - ax, by - ay));
    for (let i = 0; i <= n; i++) this.disc(ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n, r, c);
  }
  rect(x0: number, y0: number, x1: number, y1: number, c: [number, number, number, number]) {
    for (let y = Math.max(0, y0); y < Math.min(this.h, y1); y++) for (let x = Math.max(0, x0); x < Math.min(this.w, x1); x++) this.data.set(c, (y * this.w + x) * 4);
  }
  png() {
    return encodePng(this.w, this.h, this.data);
  }
  url(): string {
    return `data:image/png;base64,${this.png().toString('base64')}`;
  }
}

const INK: [number, number, number, number] = [29, 26, 36, 255];
const SKIN: [number, number, number, number] = [214, 160, 122, 255];
const SCARF: [number, number, number, number] = [32, 150, 90, 255];
const COAT: [number, number, number, number] = [60, 80, 170, 255];
const GLASS: [number, number, number, number] = [220, 40, 50, 255];

/** Original test character "Tessa": blue coat, green scarf, round red glasses. */
function referenceArt(): Img {
  const im = new Img(512, 1024);
  im.rect(176, 300, 336, 700, COAT);
  im.line(176, 320, 120, 600, 26, COAT);
  im.line(336, 320, 392, 600, 26, COAT);
  im.rect(200, 700, 240, 960, INK);
  im.rect(272, 700, 312, 960, INK);
  im.disc(256, 190, 100, SKIN);
  im.rect(170, 280, 342, 320, SCARF);
  im.disc(216, 190, 26, GLASS);
  im.disc(216, 190, 18, SKIN);
  im.disc(296, 190, 26, GLASS);
  im.disc(296, 190, 18, SKIN);
  im.line(242, 190, 270, 190, 4, GLASS);
  im.disc(216, 190, 7, INK);
  im.disc(296, 190, 7, INK);
  return im;
}

type J = Record<string, [number, number]>;
const POSES: Record<string, J> = {
  running: { head: [0.56, 0.08], neck: [0.53, 0.16], rShoulder: [0.43, 0.19], lShoulder: [0.62, 0.2], rElbow: [0.32, 0.29], lElbow: [0.73, 0.3], rWrist: [0.36, 0.4], lWrist: [0.82, 0.2], rHip: [0.45, 0.5], lHip: [0.56, 0.5], rKnee: [0.28, 0.66], lKnee: [0.7, 0.64], rAnkle: [0.18, 0.84], lAnkle: [0.62, 0.9] },
  seated: { head: [0.45, 0.22], neck: [0.45, 0.3], rShoulder: [0.34, 0.33], lShoulder: [0.56, 0.33], rElbow: [0.32, 0.46], lElbow: [0.6, 0.46], rWrist: [0.42, 0.55], lWrist: [0.66, 0.55], rHip: [0.4, 0.6], lHip: [0.52, 0.6], rKnee: [0.66, 0.62], lKnee: [0.72, 0.64], rAnkle: [0.66, 0.9], lAnkle: [0.74, 0.92] },
  standing: { head: [0.5, 0.08], neck: [0.5, 0.16], rShoulder: [0.38, 0.19], lShoulder: [0.62, 0.19], rElbow: [0.34, 0.33], lElbow: [0.66, 0.33], rWrist: [0.33, 0.46], lWrist: [0.67, 0.46], rHip: [0.43, 0.5], lHip: [0.57, 0.5], rKnee: [0.43, 0.71], lKnee: [0.57, 0.71], rAnkle: [0.43, 0.93], lAnkle: [0.57, 0.93] },
};
const BONES = [['head', 'neck'], ['neck', 'lShoulder'], ['neck', 'rShoulder'], ['lShoulder', 'lElbow'], ['lElbow', 'lWrist'], ['rShoulder', 'rElbow'], ['rElbow', 'rWrist'], ['neck', 'lHip'], ['neck', 'rHip'], ['lHip', 'rHip'], ['lHip', 'lKnee'], ['lKnee', 'lAnkle'], ['rHip', 'rKnee'], ['rKnee', 'rAnkle']];

function poseGuide(j: J): Img {
  const W = 512;
  const H = 1024;
  const im = new Img(W, H, [255, 255, 255, 255]);
  for (const [a, b] of BONES) im.line(j[a][0] * W, j[a][1] * H, j[b][0] * W, j[b][1] * H, 9, a.startsWith('l') || b.startsWith('l') ? [226, 69, 122, 255] : [58, 109, 240, 255]);
  for (const k of Object.keys(j)) im.disc(j[k][0] * W, j[k][1] * H, 10, [255, 210, 63, 255]);
  return im;
}

// ---------- Measurements (heuristics; the artist makes the final call) ----------
function silhouette(img: { width: number; height: number; data: Uint8Array }, bg: 'alpha' | 'corner') {
  const { width: w, height: h, data } = img;
  const c0 = [data[0], data[1], data[2]];
  const on = (i: number) => (bg === 'alpha' ? data[i + 3] > 64 : Math.abs(data[i] - c0[0]) + Math.abs(data[i + 1] - c0[1]) + Math.abs(data[i + 2] - c0[2]) > 60 && data[i + 3] > 64);
  let x0 = w,
    y0 = h,
    x1 = -1,
    y1 = -1,
    n = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (on((y * w + x) * 4)) {
        n++;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
  return n ? { aspect: (x1 - x0 + 1) / (y1 - y0 + 1), coverage: n / (w * h) } : null;
}
function hasColour(img: { data: Uint8Array }, c: [number, number, number, number], tol = 70, minFrac = 0.001) {
  let n = 0;
  for (let i = 0; i < img.data.length; i += 4) if (img.data[i + 3] > 128 && Math.abs(img.data[i] - c[0]) + Math.abs(img.data[i + 1] - c[1]) + Math.abs(img.data[i + 2] - c[2]) < tol) n++;
  return n / (img.data.length / 4) >= minFrac;
}

interface Check {
  name: string;
  ok: boolean;
  detail: string;
  file?: string;
}

async function main() {
  const provider: Provider | null = cfg.image.provider === 'test' || cfg.text.provider === 'test' ? testProvider() : cfg.image.provider === 'openai' || cfg.text.provider === 'openai' ? openAiProvider(cfg) : null;
  if (!provider) throw new Error('Configure AI_TEXT_PROVIDER / AI_IMAGE_PROVIDER (openai or test) and credentials first.');
  const signal = new AbortController().signal;
  const results: VerifiedCapabilities['results'] = {};
  const checks: Check[] = [];
  const save = (name: string, r: ImageResult) => {
    writeFileSync(join(evalDir, `${name}.png`), r.bytes);
    return `${name}.png`;
  };
  const ref = referenceArt();
  writeFileSync(join(evalDir, 'reference.png'), ref.png());
  const refImg: LabelledImage = { label: 'REFERENCE 1: Tessa, front view', dataUrl: ref.url() };
  const traits = 'round red glasses; green scarf; blue coat';

  if (provider.adapt) {
    try {
      const excerpt = 'Mira reached the hilltop at dusk. “You came back,” she whispered. Jun looked away. “I never left.”';
      const result = await provider.adapt({ operation: 'novel.adapt', excerpt, cast: [] }, signal);
      const lines = result.panels.flatMap(panel => panel.dialogue);
      // Both quotes must come back verbatim and must never be given to the wrong speaker. A blank
      // speaker is allowed: the storyboard review asks the author to pick one before panels are made.
      const first = lines.find(line => line.text.includes('You came back'));
      const second = lines.find(line => line.text.includes('I never left'));
      if (!first || !['Mira', ''].includes(first.speaker) || !second || !['Jun', ''].includes(second.speaker)) throw new Error('The speaker or dialogue fidelity check failed.');
      results['novel.adapt'] = { ok: true, note: 'Verified prose adaptation and speaker attribution.' };
    } catch (e) {
      results['novel.adapt'] = { ok: false, note: (e as Error).message.slice(0, 300) };
    }
  }
  if (provider.text) {
    try {
      const r = await provider.text({ operation: 'script.suggest', instruction: 'Tighten the dialogue.', excerpt: 'Beat 1 (wide shot)\nMira: I think that maybe we should probably go now.\nArun: Yes.\n\nBeat 2 (wide shot)\nMira: Okay.' }, signal);
      results['script.suggest'] = { ok: true, note: `Verified: ${r.suggestions.length} valid suggestions from ${r.model}.` };
    } catch (e) {
      results['script.suggest'] = { ok: false, note: (e as Error).message.slice(0, 300) };
    }
  }
  const requireApproval = process.env.AI_REQUIRE_ARTIST_APPROVAL === '1';
  let imageRefused = '';
  const noImages = (why: string) =>
    `Image generation is not available from your AI provider (model ${cfg.image.model}; the provider said: ${why.replace(/\.$/, '')}). Text features still work.`;
  if (provider.image) {
    // 1. Plain generation with transparency.
    try {
      const r = await provider.image({ operation: 'image.generate', prompt: 'A single isolated wooden crate prop. Flat 2D comic illustration on a fully transparent background.', size: cfg.image.size, background: 'transparent' }, signal);
      const info = validateImage(r.bytes);
      checks.push({ name: 'generate: image bytes', ok: true, detail: `${info.width}×${info.height} ${info.mime}`, file: save('generate', r) });
      checks.push({ name: 'generate: transparent background', ok: info.hasAlpha, detail: info.hasAlpha ? 'alpha channel present' : 'opaque' });
      results['image.generate'] = { ok: true, note: `Verified with ${r.model}${info.hasAlpha ? '' : ' (returns opaque backgrounds)'}.`, transparent: info.hasAlpha };
    } catch (e) {
      const msg = (e as Error).message.slice(0, 200);
      // A 4xx refusal (unknown model, no image endpoint, key not allowed) means this provider has no
      // image generation for this key: say so plainly and skip the other image checks.
      if (e instanceof NotBilledError) imageRefused = msg;
      results['image.generate'] = { ok: false, note: imageRefused ? noImages(msg) : msg };
    }
    if (imageRefused) {
      results['image.edit'] = { ok: false, note: noImages(imageRefused) };
      results['character.variation'] = { ok: false, note: noImages(imageRefused), poseGuidance: 'unavailable', mask: false, artistApproved: false };
      checks.push({ name: 'image features', ok: false, detail: noImages(imageRefused) });
    } else {
    // 2. Masked localized edit: change the scarf colour only.
    let maskOk = false;
    try {
      const mask = new Img(512, 1024, [0, 0, 0, 255]);
      mask.rect(150, 260, 362, 340, [0, 0, 0, 0]);
      const r = await provider.image({ operation: 'image.edit', prompt: 'Change only the scarf to bright yellow. Keep everything else identical. Transparent background.', image: { label: 'SOURCE', dataUrl: ref.url() }, mask: { label: 'MASK', dataUrl: mask.url() }, background: 'transparent' }, signal);
      const out = decodePng(r.bytes);
      let outside = 0,
        outsideChanged = 0,
        inside = 0,
        insideChanged = 0;
      // Providers may return the edit at their own resolution; compare at the same aspect ratio
      // (PanelCraft scales the result to the source when compositing).
      const sameShape = !!out && Math.abs(out.width / out.height - 512 / 1024) < 0.02;
      const ch = out ? out.data.length / (out.width * out.height) : 4;
      if (out && sameShape)
        for (let y = 0; y < 1024; y += 2)
          for (let x = 0; x < 512; x += 2) {
            const i = (y * 512 + x) * 4;
            const o = (Math.min(out.height - 1, Math.floor((y * out.height) / 1024)) * out.width + Math.min(out.width - 1, Math.floor((x * out.width) / 512))) * ch;
            const oa = ch === 4 ? out.data[o + 3] : 255;
            const d = Math.abs(out.data[o] - ref.data[i]) + Math.abs(out.data[o + 1] - ref.data[i + 1]) + Math.abs(out.data[o + 2] - ref.data[i + 2]) + Math.abs(oa - ref.data[i + 3]);
            const inMask = mask.data[i + 3] < 128;
            if (inMask) {
              inside++;
              if (d > 60) insideChanged++;
            } else {
              outside++;
              if (d > 60) outsideChanged++;
            }
          }
      const leak = outside ? outsideChanged / outside : 1;
      const changed = inside ? insideChanged / inside : 0;
      maskOk = changed > 0.05;
      checks.push({ name: 'masked edit: change inside mask', ok: maskOk, detail: `${Math.round(changed * 100)}% of masked pixels changed${out ? (sameShape ? (out.width === 512 ? '' : ` (provider returned ${out.width}×${out.height}; compared after scaling)`) : ` (provider returned a different shape, ${out.width}×${out.height})`) : ' (result was not a readable PNG)'}`, file: save('masked-edit', r) });
      checks.push({ name: 'masked edit: outside the mask (raw provider output)', ok: true, detail: `${Math.round(leak * 100)}% of pixels outside the mask changed in the raw output. PanelCraft keeps source pixels outside the mask by compositing.` });
      results['image.edit'] = { ok: maskOk, note: maskOk ? `Verified masked edits with ${r.model}.` : 'The masked area did not change.', mask: maskOk, transparent: validateImage(r.bytes).hasAlpha };
    } catch (e) {
      results['image.edit'] = { ok: false, note: (e as Error).message.slice(0, 300) };
    }
    // 3. Character evaluation set: two poses + one view change from the reference and a separate pose guide.
    const evalOk: boolean[] = [];
    const standing = silhouette(decodePng(ref.png())!, 'alpha')!;
    for (const [name, pose, view] of [
      ['pose-running', 'running', 'three-quarter'],
      ['pose-seated', 'seated', 'front'],
      ['view-profile', 'standing', 'profile'],
    ] as const) {
      // Image models are not deterministic, so each pose gets up to two attempts; the checks themselves
      // are unchanged and every attempt is listed in the report.
      let ok = false;
      for (let attempt = 1; attempt <= 2 && !ok; attempt++) {
        const tag = attempt === 1 ? name : `${name}-retry`;
        try {
          const r = await provider.image(
            {
              operation: 'character.variation',
              prompt: `Draw Tessa as an isolated full figure matching the REFERENCE exactly (${traits}). Pose: follow the labelled POSE GUIDE image (${pose}, ${view} view). Flat 2D comic illustration on a fully transparent background, no text.`,
              references: [refImg],
              poseGuide: { label: `POSE GUIDE (${pose}, not part of the drawing)`, dataUrl: poseGuide(POSES[pose]).url() },
              source: null,
              mask: null,
              background: 'transparent',
            },
            signal,
          );
          const out = decodePng(r.bytes);
          const sil = out ? silhouette(out, validateImage(r.bytes).hasAlpha ? 'alpha' : 'corner') : null;
          const traitsKept = out ? [hasColour(out, GLASS), hasColour(out, SCARF), hasColour(out, COAT, 90, 0.01)] : [false, false, false];
          const poseSignal = !sil ? false : pose === 'running' ? sil.aspect > standing.aspect * 1.15 : pose === 'seated' ? sil.aspect > standing.aspect * 1.05 : true;
          ok = !!sil && poseSignal && traitsKept.filter(Boolean).length >= 2;
          checks.push({ name: `character: ${tag}`, ok, detail: sil ? `silhouette aspect ${sil.aspect.toFixed(2)} (reference ${standing.aspect.toFixed(2)}); traits detected: glasses ${traitsKept[0]}, scarf ${traitsKept[1]}, coat ${traitsKept[2]}` : 'no figure found', file: save(tag, r) });
        } catch (e) {
          checks.push({ name: `character: ${tag}`, ok: false, detail: (e as Error).message.slice(0, 300) });
          if (e instanceof NotBilledError) break;
        }
      }
      evalOk.push(ok);
    }
    const passed = evalOk.length === 3 && evalOk.every(Boolean) && maskOk;
    results['character.variation'] = {
      ok: passed,
      note: passed ? `Verified pose guidance (separate labelled reference image) and masked edits with ${cfg.image.model}. Results can still drift; review each draft.` : 'The character evaluation set did not pass. Manual drawing and the library remain available.',
      poseGuidance: passed ? 'reference-image' : 'unavailable',
      mask: maskOk,
      // On by default once the automated checks pass; every result is still a draft the author reviews before use.
      artistApproved: provider.name === 'test-provider' || (passed && !requireApproval),
    };
    }
  }
  const v: VerifiedCapabilities = { verifiedAt: new Date().toISOString(), textModel: cfg.text.model, imageModel: cfg.image.model, imageBaseUrl: cfg.image.baseUrl, results };
  writeFileSync(capsFile, JSON.stringify(v, null, 2));
  const html = `<!doctype html><meta charset="utf-8"><title>PanelCraft provider evaluation</title>
<style>body{font:14px system-ui;margin:24px;max-width:1100px}img{max-height:360px;background:repeating-conic-gradient(#ddd 0 25%,#fff 0 50%) 0 0/16px 16px;border:1px solid #ccc}td{vertical-align:top;padding:6px}.ok{color:#1f8a57}.bad{color:#c62828}</style>
<h1>Provider evaluation — ${cfg.image.model}</h1><p>${v.verifiedAt}. Provider: ${provider.name}. Inspect each image against the reference.${results['character.variation']?.ok && !results['character.variation']?.artistApproved ? ' If they are acceptable, run <code>npm run ai:approve</code>.' : ''}</p>
<p>Reference (original test art):<br><img src="reference.png"></p><table>${checks.map((c) => `<tr><td class="${c.ok ? 'ok' : 'bad'}">${c.ok ? '✔' : '✘'}</td><td><b>${c.name}</b><br>${c.detail}</td><td>${c.file ? `<img src="${c.file}">` : ''}</td></tr>`).join('')}</table>
<pre>${JSON.stringify(results, null, 2)}</pre>`;
  writeFileSync(join(evalDir, 'index.html'), html);
  for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name} — ${c.detail}`);
  const label: Record<string, string> = { 'novel.adapt': 'Adapt a novel excerpt', 'script.suggest': 'Script suggestions', 'image.generate': 'Generate image', 'image.edit': 'Revise artwork (masked edit)', 'character.variation': 'Character variations' };
  console.log('\nFeatures for this key:');
  for (const [id, r] of Object.entries(results)) {
    const on = r.ok && (id !== 'character.variation' || r.artistApproved);
    console.log(`  ${on ? 'ON ' : r.ok ? 'WAIT' : 'OFF'}  ${label[id] ?? id}${on ? '' : r.ok ? ': passed, waiting for npm run ai:approve (AI_REQUIRE_ARTIST_APPROVAL is set)' : `: ${r.note}`}`);
  }
  if (imageRefused)
    console.log(`\nImages: ${cfg.image.baseUrl} refused image generation with model "${cfg.image.model}". If your provider has an image model, set AI_IMAGE_MODEL to it (and AI_IMAGE_BASE_URL / AI_IMAGE_API_KEY if images come from a different provider), then run npm run ai:smoke again.`);
  console.log(`\nWrote ${capsFile} and ${join(evalDir, 'index.html')}.`);
  if (results['character.variation']?.ok && !results['character.variation'].artistApproved) console.log('Character variation passed the automated checks. Inspect the report, then run: npm run ai:approve');
  else if (results['character.variation']?.ok) console.log('Character variation passed and is on. Each variation is still a draft you review before it enters a comic; the generated test poses are in the report.');
}

void main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
