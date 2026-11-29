import type { Framing, JointName, Point, PoseGuide } from '../domain/types';

export const JOINTS: JointName[] = ['head', 'neck', 'lShoulder', 'rShoulder', 'lElbow', 'rElbow', 'lWrist', 'rWrist', 'lHip', 'rHip', 'lKnee', 'rKnee', 'lAnkle', 'rAnkle'];

export const BONES: [JointName, JointName][] = [
  ['head', 'neck'],
  ['neck', 'lShoulder'],
  ['neck', 'rShoulder'],
  ['lShoulder', 'lElbow'],
  ['lElbow', 'lWrist'],
  ['rShoulder', 'rElbow'],
  ['rElbow', 'rWrist'],
  ['neck', 'lHip'],
  ['neck', 'rHip'],
  ['lHip', 'rHip'],
  ['lHip', 'lKnee'],
  ['lKnee', 'lAnkle'],
  ['rHip', 'rKnee'],
  ['rKnee', 'rAnkle'],
];

const J = (o: Record<JointName, [number, number]>): Record<JointName, Point> => Object.fromEntries(Object.entries(o).map(([k, [x, y]]) => [k, { x, y }])) as Record<JointName, Point>;

/** Normalized joints in a 1:2 portrait frame (x 0..1, y 0..1). "l" is the figure's left (viewer's right). */
export const POSE_PRESETS: Record<string, { label: string; joints: Record<JointName, Point> }> = {
  standing: {
    label: 'Standing',
    joints: J({ head: [0.5, 0.08], neck: [0.5, 0.16], rShoulder: [0.38, 0.19], lShoulder: [0.62, 0.19], rElbow: [0.34, 0.33], lElbow: [0.66, 0.33], rWrist: [0.33, 0.46], lWrist: [0.67, 0.46], rHip: [0.43, 0.5], lHip: [0.57, 0.5], rKnee: [0.43, 0.71], lKnee: [0.57, 0.71], rAnkle: [0.43, 0.93], lAnkle: [0.57, 0.93] }),
  },
  seated: {
    label: 'Seated',
    joints: J({ head: [0.45, 0.22], neck: [0.45, 0.3], rShoulder: [0.34, 0.33], lShoulder: [0.56, 0.33], rElbow: [0.32, 0.46], lElbow: [0.6, 0.46], rWrist: [0.42, 0.55], lWrist: [0.66, 0.55], rHip: [0.4, 0.6], lHip: [0.52, 0.6], rKnee: [0.66, 0.62], lKnee: [0.72, 0.64], rAnkle: [0.66, 0.9], lAnkle: [0.74, 0.92] }),
  },
  running: {
    label: 'Running',
    joints: J({ head: [0.56, 0.08], neck: [0.53, 0.16], rShoulder: [0.43, 0.19], lShoulder: [0.62, 0.2], rElbow: [0.32, 0.29], lElbow: [0.73, 0.3], rWrist: [0.36, 0.4], lWrist: [0.82, 0.2], rHip: [0.45, 0.5], lHip: [0.56, 0.5], rKnee: [0.28, 0.66], lKnee: [0.7, 0.64], rAnkle: [0.18, 0.84], lAnkle: [0.62, 0.9] }),
  },
  reaching: {
    label: 'Reaching',
    joints: J({ head: [0.5, 0.09], neck: [0.5, 0.17], rShoulder: [0.38, 0.2], lShoulder: [0.62, 0.2], rElbow: [0.34, 0.34], lElbow: [0.76, 0.14], rWrist: [0.34, 0.47], lWrist: [0.9, 0.07], rHip: [0.43, 0.51], lHip: [0.57, 0.51], rKnee: [0.42, 0.72], lKnee: [0.6, 0.71], rAnkle: [0.41, 0.93], lAnkle: [0.64, 0.93] }),
  },
  crouching: {
    label: 'Crouching',
    joints: J({ head: [0.5, 0.34], neck: [0.5, 0.42], rShoulder: [0.38, 0.45], lShoulder: [0.62, 0.45], rElbow: [0.32, 0.58], lElbow: [0.68, 0.58], rWrist: [0.38, 0.7], lWrist: [0.62, 0.7], rHip: [0.43, 0.68], lHip: [0.57, 0.68], rKnee: [0.3, 0.74], lKnee: [0.7, 0.74], rAnkle: [0.38, 0.94], lAnkle: [0.62, 0.94] }),
  },
};

export const VIEWS = ['front', 'three-quarter', 'profile', 'back'];

export function presetGuide(preset: keyof typeof POSE_PRESETS | string, view = 'front', framing: Framing = 'wide'): PoseGuide {
  const p = POSE_PRESETS[preset] ?? POSE_PRESETS.standing;
  return { preset, view, framing, joints: structuredClone(p.joints) };
}

/** Plain-language summary of the pose for the prompt. */
export function describePose(g: PoseGuide): string {
  const j = g.joints;
  const arm = (side: 'l' | 'r') => {
    const s = j[`${side}Shoulder`];
    const w = j[`${side}Wrist`];
    if (w.y < s.y - 0.04) return 'raised above the shoulder';
    if (Math.abs(w.x - s.x) > 0.25) return 'extended outward';
    return 'lowered';
  };
  const hipsY = (j.lHip.y + j.rHip.y) / 2;
  const kneesY = (j.lKnee.y + j.rKnee.y) / 2;
  const stance = j.head.y > 0.3 ? 'crouching low' : Math.abs(kneesY - hipsY) < 0.08 ? 'seated' : Math.abs(j.lAnkle.x - j.rAnkle.x) > 0.3 ? 'mid-stride' : 'standing';
  return `${POSE_PRESETS[g.preset]?.label ?? 'Custom'} pose (${stance}), ${g.view} view, ${g.framing === 'close' ? 'close-up' : g.framing} framing; figure's right arm ${arm('r')}, left arm ${arm('l')}.`;
}

/** Render the mannequin as a labelled guide image (white background, coloured limbs, joint markers). */
export async function renderPoseGuide(g: PoseGuide, w = 512): Promise<Blob> {
  const h = w * 2;
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  const P = (n: JointName) => ({ x: g.joints[n].x * w, y: g.joints[n].y * h });
  ctx.lineCap = 'round';
  for (const [a, b] of BONES) {
    const left = a.startsWith('l') || b.startsWith('l');
    ctx.strokeStyle = left ? '#e2457a' : '#3a6df0';
    ctx.lineWidth = w * 0.035;
    ctx.beginPath();
    ctx.moveTo(P(a).x, P(a).y);
    ctx.lineTo(P(b).x, P(b).y);
    ctx.stroke();
  }
  const head = P('head');
  ctx.strokeStyle = '#222';
  ctx.lineWidth = w * 0.015;
  ctx.beginPath();
  ctx.arc(head.x, head.y, w * 0.07, 0, Math.PI * 2);
  ctx.stroke();
  for (const n of JOINTS) {
    const p = P(n);
    ctx.fillStyle = '#ffd23f';
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, w * 0.018, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = '#222';
  ctx.font = `600 ${Math.round(w * 0.035)}px system-ui, sans-serif`;
  ctx.fillText(`POSE GUIDE — ${g.view.toUpperCase()} VIEW`, w * 0.04, h - w * 0.04);
  ctx.font = `${Math.round(w * 0.028)}px system-ui, sans-serif`;
  ctx.fillText('blue = figure right, pink = figure left', w * 0.04, h - w * 0.09);
  return c.convertToBlob({ type: 'image/png' });
}

// ---------- Masks and compositing ----------

/**
 * Convert a painted mask (opaque = editable) into the provider's convention:
 * a PNG the size of the source where transparent pixels are editable.
 */
export async function providerMask(painted: OffscreenCanvas | HTMLCanvasElement, w: number, h: number): Promise<Blob> {
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.drawImage(painted, 0, 0, w, h);
  return c.convertToBlob({ type: 'image/png' });
}

/** Keep source pixels outside the painted mask; take the returned image inside it (feathered edge). */
export async function compositePatch(source: Blob, result: Blob, painted: OffscreenCanvas | HTMLCanvasElement, feather = 3): Promise<Blob> {
  const src = await createImageBitmap(source);
  const res = await createImageBitmap(result);
  const w = src.width;
  const h = src.height;
  const out = new OffscreenCanvas(w, h);
  const ctx = out.getContext('2d')!;
  const patch = new OffscreenCanvas(w, h);
  const pc = patch.getContext('2d')!;
  pc.drawImage(res, 0, 0, w, h);
  pc.globalCompositeOperation = 'destination-in';
  pc.filter = feather > 0 ? `blur(${feather}px)` : 'none';
  pc.drawImage(painted, 0, 0, w, h);
  // Clear the masked area of the source so a transparent result can remove pixels there.
  ctx.drawImage(src, 0, 0);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.filter = feather > 0 ? `blur(${feather}px)` : 'none';
  ctx.drawImage(painted, 0, 0, w, h);
  ctx.filter = 'none';
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(patch, 0, 0);
  return out.convertToBlob({ type: 'image/png' });
}

/** Remove a flat background by flood-filling from the image corners (for opaque provider results). */
export async function removeBackground(blob: Blob, tolerance = 28): Promise<Blob> {
  const bmp = await createImageBitmap(blob);
  const w = bmp.width;
  const h = bmp.height;
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const seen = new Uint8Array(w * h);
  const tol = tolerance * tolerance * 3;
  for (const [sx, sy] of [
    [0, 0],
    [w - 1, 0],
    [0, h - 1],
    [w - 1, h - 1],
  ]) {
    const i0 = (sy * w + sx) * 4;
    const r0 = d[i0];
    const g0 = d[i0 + 1];
    const b0 = d[i0 + 2];
    const stack = [sy * w + sx];
    while (stack.length) {
      const i = stack.pop()!;
      if (seen[i]) continue;
      const j = i * 4;
      const dr = d[j] - r0;
      const dg = d[j + 1] - g0;
      const db = d[j + 2] - b0;
      if (dr * dr + dg * dg + db * db > tol) continue;
      seen[i] = 1;
      d[j + 3] = 0;
      const x = i % w;
      if (x > 0) stack.push(i - 1);
      if (x < w - 1) stack.push(i + 1);
      if (i >= w) stack.push(i - w);
      if (i < w * (h - 1)) stack.push(i + w);
    }
  }
  ctx.putImageData(img, 0, 0);
  return c.convertToBlob({ type: 'image/png' });
}

/** Rasterize any stored asset (including SVG) to a PNG blob, scaled to fit within `max` pixels. */
export async function toPng(blob: Blob, max = 1024): Promise<{ blob: Blob; width: number; height: number }> {
  let src: CanvasImageSource & { width: number; height: number };
  if (blob.type === 'image/svg+xml') {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.src = url;
    await img.decode();
    src = img;
    URL.revokeObjectURL(url);
  } else src = await createImageBitmap(blob);
  const k = Math.min(1, max / Math.max(src.width, src.height));
  const w = Math.max(16, Math.round((src.width * k) / 16) * 16);
  const h = Math.max(16, Math.round((src.height * k) / 16) * 16);
  const c = new OffscreenCanvas(w, h);
  c.getContext('2d')!.drawImage(src, 0, 0, w, h);
  return { blob: await c.convertToBlob({ type: 'image/png' }), width: w, height: h };
}
