// Bright, webtoon-style backdrops, effects, overlays and props (original PanelCraft art, CC0).
import { INK, n, rng, shade, svgDoc } from './util';

export type ArtKind = 'backdrop' | 'effect' | 'overlay' | 'prop' | 'creature';

export interface ArtPiece {
  key: string;
  kind: ArtKind;
  name: string;
  /** Short description shown in the library. */
  hint: string;
  width: number;
  height: number;
  svg: string;
  /** Props: where a character's hand holds it. */
  hand?: { x: number; y: number };
  /** Overlays: suggested blend mode. */
  blend?: 'normal' | 'screen' | 'multiply' | 'overlay';
}

const W = 800;
const H = 600;
/** Panel-space effects and overlays are tall so they cover webtoon panels. */
const FW = 800;
const FH = 1100;

const lin = (id: string, stops: [number, string, number?][], x2 = 0, y2 = 1) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}"${a !== undefined ? ` stop-opacity="${a}"` : ''}/>`).join('')}</linearGradient>`;
const rad = (id: string, stops: [number, string, number?][], cx = 0.5, cy = 0.5, r = 0.5) =>
  `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${r}">${stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}"${a !== undefined ? ` stop-opacity="${a}"` : ''}/>`).join('')}</radialGradient>`;
const blur = (id: string, sd: number) => `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${sd}"/></filter>`;

function sparkle(x: number, y: number, r: number, fill: string, opacity = 1) {
  const k = r * 0.22;
  return `<path d="M${n(x)} ${n(y - r)} Q${n(x + k)} ${n(y - k)} ${n(x + r)} ${n(y)} Q${n(x + k)} ${n(y + k)} ${n(x)} ${n(y + r)} Q${n(x - k)} ${n(y + k)} ${n(x - r)} ${n(y)} Q${n(x - k)} ${n(y - k)} ${n(x)} ${n(y - r)} Z" fill="${fill}" opacity="${opacity}"/>`;
}

function petal(x: number, y: number, s: number, rot: number, fill: string) {
  return `<path transform="translate(${n(x)} ${n(y)}) rotate(${n(rot)}) scale(${n(s)})" d="M0 -10 C7 -10 10 -2 6 6 L0 3 L-6 6 C-10 -2 -7 -10 0 -10 Z" fill="${fill}" stroke="${shade(fill, -0.25)}" stroke-width="0.8"/>`;
}

function cloud(x: number, y: number, s: number, fill: string, opacity = 1) {
  return `<g transform="translate(${n(x)} ${n(y)}) scale(${n(s)})" opacity="${opacity}"><ellipse cx="0" cy="0" rx="60" ry="22" fill="${fill}"/><ellipse cx="-30" cy="-12" rx="30" ry="22" fill="${fill}"/><ellipse cx="18" cy="-20" rx="36" ry="28" fill="${fill}"/><ellipse cx="50" cy="-6" rx="26" ry="18" fill="${fill}"/></g>`;
}

function rose(x: number, y: number, r: number, fill: string) {
  const d = shade(fill, -0.3);
  return `<g transform="translate(${n(x)} ${n(y)})"><circle r="${r}" fill="${fill}" stroke="${d}" stroke-width="1.5"/><path d="M${-r * 0.6} 0 C${-r * 0.6} ${-r * 0.7} ${r * 0.6} ${-r * 0.7} ${r * 0.5} 0 C${r * 0.4} ${r * 0.5} ${-r * 0.3} ${r * 0.5} ${-r * 0.2} 0 C${-r * 0.1} ${-r * 0.3} ${r * 0.25} ${-r * 0.3} ${r * 0.2} 0" fill="none" stroke="${d}" stroke-width="${n(r * 0.14)}" stroke-linecap="round"/></g>`;
}

// ---------------------------------------------------------------- backdrops (scene space 800 × 600)

function rooftopSunset(): string {
  const r = rng(11);
  const defs = lin('rs-sky', [[0, '#5b3fa8'], [0.35, '#e8559a'], [0.68, '#ff9a5a'], [1, '#ffd27a']]) + rad('rs-sun', [[0, '#fffbe0'], [0.4, '#ffe9a0', 0.9], [1, '#ffb36b', 0]]) + lin('rs-floor', [[0, '#c9b4c8'], [1, '#8f7598']]) + blur('rs-b', 6);
  let s = `<rect width="${W}" height="${H}" fill="url(#rs-sky)"/>`;
  s += `<circle cx="560" cy="300" r="190" fill="url(#rs-sun)"/><circle cx="560" cy="300" r="62" fill="#fff6d2"/>`;
  s += cloud(160, 120, 1.4, '#ffc0d8', 0.8) + cloud(420, 70, 1.1, '#ffd6e6', 0.7) + cloud(700, 160, 1.2, '#ffb8c8', 0.75) + cloud(300, 210, 0.9, '#ffd0a8', 0.7);
  // City skyline.
  let sky = '';
  for (let x = -10; x < W; ) {
    const w = 30 + r() * 50;
    const h = 60 + r() * 120;
    sky += `<rect x="${n(x)}" y="${n(400 - h)}" width="${n(w)}" height="${n(h + 40)}" fill="#7a4f9a"/>`;
    for (let wy = 400 - h + 10; wy < 390; wy += 16) for (let wx = x + 6; wx < x + w - 8; wx += 12) if (r() > 0.55) sky += `<rect x="${n(wx)}" y="${n(wy)}" width="5" height="7" fill="#ffd98a" opacity="0.85"/>`;
    x += w + 2;
  }
  s += `<g opacity="0.9">${sky}</g><rect y="392" width="${W}" height="20" fill="#8e5fa6" opacity="0.6"/>`;
  // Rooftop floor and railing.
  s += `<path d="M0 430 L800 430 L800 600 L0 600 Z" fill="url(#rs-floor)"/>`;
  for (let i = 0; i <= 10; i++) s += `<path d="M${400 + (i - 5) * 60} 430 L${400 + (i - 5) * 190} 600" stroke="#7d6488" stroke-width="2" opacity="0.6"/>`;
  for (const y of [455, 490, 540]) s += `<path d="M0 ${y} L800 ${y}" stroke="#7d6488" stroke-width="2" opacity="0.5"/>`;
  s += `<path d="M0 330 L800 330" stroke="#4a3560" stroke-width="7"/><path d="M0 380 L800 380" stroke="#4a3560" stroke-width="4"/>`;
  let mesh = '';
  for (let x = -40; x < 840; x += 22) mesh += `M${x} 332 L${x + 98} 430 M${x + 98} 332 L${x} 430 `;
  s += `<path d="${mesh}" stroke="#4a3560" stroke-width="1.4" opacity="0.55" fill="none"/>`;
  for (let x = 20; x < 800; x += 120) s += `<rect x="${x}" y="326" width="8" height="106" fill="#3e2c52"/>`;
  // Blossom branch.
  s += `<path d="M800 20 C720 40 660 70 600 60 M700 46 C680 90 690 120 670 150 M640 64 C610 40 570 40 540 30" stroke="#5a3346" stroke-width="9" fill="none" stroke-linecap="round"/>`;
  for (let i = 0; i < 70; i++) {
    const x = 530 + r() * 280;
    const y = 10 + r() * 150;
    s += `<circle cx="${n(x)}" cy="${n(y)}" r="${n(6 + r() * 9)}" fill="${['#ffc3dc', '#ffd8e8', '#ff9fc5'][i % 3]}" opacity="0.95"/>`;
  }
  s += `<g filter="url(#rs-b)" opacity="0.6">${cloud(560, 300, 2.4, '#fff1c8', 0.5)}</g>`;
  return svgDoc(W, H, s, defs);
}

function gateNight(): string {
  const r = rng(23);
  const defs =
    lin('gn-sky', [[0, '#090824'], [0.55, '#25195a'], [1, '#4a2a7a']]) +
    rad('gn-gate', [[0, '#ffffff'], [0.25, '#9ff6ff'], [0.55, '#3a7dff', 0.85], [0.8, '#8a2be2', 0.5], [1, '#2a0a5a', 0]]) +
    rad('gn-halo', [[0, '#7fd8ff', 0.7], [1, '#7fd8ff', 0]]) +
    blur('gn-b', 8) +
    blur('gn-b2', 3);
  let s = `<rect width="${W}" height="${H}" fill="url(#gn-sky)"/>`;
  for (let i = 0; i < 120; i++) s += `<circle cx="${n(r() * W)}" cy="${n(r() * 330)}" r="${n(0.6 + r() * 1.6)}" fill="#ffffff" opacity="${n(0.4 + r() * 0.6)}"/>`;
  s += `<ellipse cx="400" cy="250" rx="330" ry="260" fill="url(#gn-halo)"/>`;
  // Ruined towers.
  let city = '';
  for (let x = -20; x < W; ) {
    const w = 40 + r() * 60;
    const h = 120 + r() * 200;
    const top = 470 - h;
    const broken = `M${n(x)} 480 L${n(x)} ${n(top + 20)} L${n(x + w * 0.3)} ${n(top)} L${n(x + w * 0.5)} ${n(top + 28)} L${n(x + w * 0.75)} ${n(top + 8)} L${n(x + w)} ${n(top + 34)} L${n(x + w)} 480 Z`;
    city += `<path d="${broken}" fill="#1a1238" stroke="#3a2a70" stroke-width="2"/>`;
    for (let wy = top + 40; wy < 460; wy += 22) for (let wx = x + 8; wx < x + w - 10; wx += 16) if (r() > 0.72) city += `<rect x="${n(wx)}" y="${n(wy)}" width="6" height="9" fill="#ffb347" opacity="0.7"/>`;
    x += w + 12 + r() * 30;
  }
  s += city;
  // The gate.
  s += `<ellipse cx="400" cy="260" rx="150" ry="215" fill="#6a3cff" opacity="0.55" filter="url(#gn-b)"/>`;
  s += `<ellipse cx="400" cy="260" rx="120" ry="190" fill="url(#gn-gate)"/>`;
  for (let i = 0; i < 6; i++) s += `<ellipse cx="400" cy="260" rx="${120 - i * 16}" ry="${190 - i * 26}" fill="none" stroke="${i % 2 ? '#c9f7ff' : '#7b5cff'}" stroke-width="${3 - i * 0.3}" opacity="${0.9 - i * 0.1}" transform="rotate(${i * 9 - 20} 400 260)"/>`;
  let bolts = '';
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    let x = 400 + Math.cos(a) * 110;
    let y = 260 + Math.sin(a) * 175;
    let d = `M${n(x)} ${n(y)}`;
    for (let k = 0; k < 4; k++) {
      x += Math.cos(a) * 24 + (r() - 0.5) * 24;
      y += Math.sin(a) * 24 + (r() - 0.5) * 24;
      d += ` L${n(x)} ${n(y)}`;
    }
    bolts += `<path d="${d}" stroke="#bff6ff" stroke-width="2.4" fill="none" stroke-linejoin="round"/>`;
  }
  s += `<g filter="url(#gn-b2)">${bolts}</g>${bolts}`;
  // Cracked ground.
  s += `<path d="M0 470 L800 470 L800 600 L0 600 Z" fill="#20163f"/>`;
  s += `<path d="M400 480 L360 520 L380 560 L330 600 M400 480 L450 530 L430 570 L470 600 M400 480 L300 500 L220 520 M400 480 L520 496 L620 530" stroke="#7fe8ff" stroke-width="3" fill="none" opacity="0.9"/>`;
  s += `<ellipse cx="400" cy="486" rx="200" ry="22" fill="#6fdcff" opacity="0.35" filter="url(#gn-b)"/>`;
  for (let i = 0; i < 18; i++) s += `<path d="M${n(r() * W)} ${n(500 + r() * 90)} l${n(8 + r() * 14)} -${n(4 + r() * 8)} l${n(6 + r() * 10)} ${n(6 + r() * 8)} Z" fill="#2e2258" stroke="#5a48a0" stroke-width="1"/>`;
  return svgDoc(W, H, s, defs);
}

function palaceGarden(): string {
  const r = rng(37);
  const defs = lin('pg-sky', [[0, '#7fc8ff'], [0.6, '#c8ecff'], [1, '#fff4e0']]) + lin('pg-stone', [[0, '#ffffff'], [1, '#e6e0f0']]) + lin('pg-path', [[0, '#f4e6c8'], [1, '#e2cfa4']]) + rad('pg-sun', [[0, '#ffffff', 0.9], [1, '#ffffff', 0]]);
  let s = `<rect width="${W}" height="${H}" fill="url(#pg-sky)"/><circle cx="130" cy="80" r="160" fill="url(#pg-sun)"/>`;
  s += cloud(560, 80, 1.3, '#ffffff', 0.95) + cloud(260, 140, 0.9, '#ffffff', 0.85) + cloud(720, 190, 0.8, '#ffffff', 0.8);
  // Palace.
  s += `<rect x="140" y="170" width="520" height="230" fill="url(#pg-stone)" stroke="#b9aecf" stroke-width="2"/>`;
  s += `<path d="M330 170 C330 90 470 90 470 170 Z" fill="#e8f0ff" stroke="#b9aecf" stroke-width="2"/><path d="M400 70 L400 104" stroke="#e7bf4f" stroke-width="4"/><circle cx="400" cy="66" r="7" fill="#f2c75c"/>`;
  s += `<path d="M120 172 L400 120 L680 172 Z" fill="#f6f2ff" stroke="#b9aecf" stroke-width="2"/>`;
  for (let x = 170; x <= 630; x += 46) s += `<rect x="${x}" y="196" width="16" height="190" fill="#ffffff" stroke="#c9bfdc" stroke-width="1.5"/><rect x="${x - 4}" y="190" width="24" height="10" fill="#f2c75c"/>`;
  for (let x = 196; x < 620; x += 92) s += `<path d="M${x} 330 L${x} 270 C${x} 240 ${x + 40} 240 ${x + 40} 270 L${x + 40} 330 Z" fill="#8fb4ea" stroke="#b9aecf" stroke-width="1.5" opacity="0.85"/>`;
  s += `<rect x="120" y="386" width="560" height="22" fill="#efe8f8" stroke="#b9aecf" stroke-width="1.5"/>`;
  // Hedges with roses.
  s += `<path d="M0 360 C60 330 120 350 170 340 C200 336 230 360 250 400 L0 420 Z" fill="#3f9a5a"/><path d="M800 360 C740 330 680 350 630 340 C600 336 570 360 550 400 L800 420 Z" fill="#3f9a5a"/>`;
  for (let i = 0; i < 40; i++) {
    const left = i % 2 === 0;
    const x = left ? r() * 240 : 560 + r() * 240;
    const y = 350 + r() * 60;
    s += rose(x, y, 6 + r() * 5, ['#ff4f7a', '#ff8fb0', '#ffffff'][i % 3]);
  }
  // Path and fountain.
  s += `<path d="M0 410 L800 410 L800 600 L0 600 Z" fill="#7ccf7a"/><path d="M330 410 L470 410 L620 600 L180 600 Z" fill="url(#pg-path)"/>`;
  s += `<ellipse cx="400" cy="470" rx="120" ry="26" fill="#bfe8ff" stroke="#b9aecf" stroke-width="3"/><rect x="388" y="420" width="24" height="50" fill="#ffffff" stroke="#b9aecf" stroke-width="2"/><ellipse cx="400" cy="420" rx="40" ry="9" fill="#e8f6ff" stroke="#b9aecf" stroke-width="2"/>`;
  s += `<path d="M400 410 C380 380 360 390 350 420 M400 410 C420 380 440 390 450 420 M400 410 L400 380" stroke="#ffffff" stroke-width="4" fill="none" opacity="0.9"/>`;
  for (let i = 0; i < 26; i++) s += sparkle(r() * W, r() * 300, 4 + r() * 8, '#ffffff', 0.85);
  return svgDoc(W, H, s, defs);
}

function gymCourt(): string {
  const r = rng(41);
  const defs = lin('gc-wall', [[0, '#f3e3c4'], [1, '#e2c99e']]) + lin('gc-floor', [[0, '#e8a964'], [1, '#c97b3c']]) + lin('gc-ray', [[0, '#ffffff', 0.75], [1, '#ffffff', 0]], 0.3, 1);
  let s = `<rect width="${W}" height="${H}" fill="url(#gc-wall)"/>`;
  // Windows and light rays.
  for (let x = 40; x < W; x += 150) s += `<rect x="${x}" y="30" width="110" height="120" fill="#bfe6ff" stroke="#8a6a4a" stroke-width="5"/><path d="M${x + 55} 30 L${x + 55} 150 M${x} 90 L${x + 110} 90" stroke="#8a6a4a" stroke-width="4"/>`;
  for (let x = 40; x < W; x += 150) s += `<path d="M${x} 150 L${x + 110} 150 L${x + 260} 600 L${x + 60} 600 Z" fill="url(#gc-ray)" opacity="0.45"/>`;
  // Banners and bleachers.
  const banners = ['#e8343e', '#2f6fe0', '#ffd23f', '#e8343e', '#2f6fe0'];
  banners.forEach((c, i) => (s += `<path d="M${60 + i * 150} 170 L${150 + i * 150} 170 L${150 + i * 150} 220 L${105 + i * 150} 236 L${60 + i * 150} 220 Z" fill="${c}" stroke="#5a4030" stroke-width="2"/><text x="${105 + i * 150}" y="207" font-family="Arial Black, Arial, sans-serif" font-size="22" font-weight="900" text-anchor="middle" fill="#ffffff">${['GO!', 'WIN', '★', 'FIGHT', '#7'][i]}</text>`));
  for (let i = 0; i < 4; i++) s += `<rect x="0" y="${250 + i * 26}" width="${W}" height="24" fill="${i % 2 ? '#7a5a8e' : '#8e6aa4'}"/>`;
  for (let i = 0; i < 60; i++) s += `<circle cx="${n(r() * W)}" cy="${n(256 + Math.floor(r() * 4) * 26)}" r="${n(6 + r() * 3)}" fill="${['#f2c7a8', '#d8a07a', '#2b2233', '#e8343e', '#2f6fe0'][i % 5]}" opacity="0.8"/>`;
  // Floor with court lines.
  s += `<path d="M0 360 L800 360 L800 600 L0 600 Z" fill="url(#gc-floor)"/>`;
  for (let i = 0; i < 24; i++) s += `<path d="M${n(-200 + i * 50)} 360 L${n(-600 + i * 100)} 600" stroke="#b86e34" stroke-width="1.5" opacity="0.6"/>`;
  s += `<path d="M60 380 L740 380 L800 470 L0 470 Z" fill="none" stroke="#ffffff" stroke-width="5"/><path d="M0 560 L800 560" stroke="#ffffff" stroke-width="6"/><path d="M400 380 L400 600" stroke="#ffffff" stroke-width="5" opacity="0.6"/>`;
  s += `<ellipse cx="400" cy="520" rx="180" ry="30" fill="#ffffff" opacity="0.18"/>`;
  // Net.
  s += `<path d="M120 250 L120 470 M680 250 L680 470" stroke="#3a3a48" stroke-width="7"/><rect x="120" y="262" width="560" height="64" fill="none" stroke="#2b2b38" stroke-width="3"/>`;
  let mesh = '';
  for (let x = 120; x <= 680; x += 14) mesh += `M${x} 262 L${x} 326 `;
  for (let y = 262; y <= 326; y += 12) mesh += `M120 ${y} L680 ${y} `;
  s += `<path d="${mesh}" stroke="#2b2b38" stroke-width="1" opacity="0.6"/><rect x="120" y="258" width="560" height="10" fill="#ffffff" stroke="#2b2b38" stroke-width="2"/>`;
  return svgDoc(W, H, s, defs);
}

function neonAlley(): string {
  const r = rng(53);
  const defs = lin('na-sky', [[0, '#120a2e'], [0.6, '#3a1260'], [1, '#ff3fa8']]) + lin('na-wet', [[0, '#1a1236'], [1, '#2a1650']]) + blur('na-g', 4) + blur('na-g2', 10);
  let s = `<rect width="${W}" height="${H}" fill="url(#na-sky)"/>`;
  // Distant towers.
  for (let x = 160; x < 640; x += 30 + r() * 30) {
    const h = 150 + r() * 220;
    s += `<rect x="${n(x)}" y="${n(380 - h)}" width="${n(24 + r() * 20)}" height="${n(h)}" fill="#2a1a52" opacity="0.85"/>`;
    for (let y = 380 - h + 8; y < 370; y += 12) if (r() > 0.5) s += `<rect x="${n(x + 4)}" y="${n(y)}" width="${n(14)}" height="2" fill="${r() > 0.5 ? '#3ff0e0' : '#ff4fe0'}" opacity="0.7"/>`;
  }
  // Alley walls.
  s += `<path d="M0 0 L200 0 L240 80 L240 470 L0 600 Z" fill="#1c1430"/><path d="M800 0 L600 0 L560 80 L560 470 L800 600 Z" fill="#1c1430"/>`;
  for (let y = 40; y < 460; y += 40) s += `<path d="M0 ${y + 40} L240 ${y}" stroke="#2c2048" stroke-width="2"/><path d="M800 ${y + 40} L560 ${y}" stroke="#2c2048" stroke-width="2"/>`;
  // Neon signs.
  const sign = (x: number, y: number, w: number, h: number, c: string, text: string, rot = 0) =>
    `<g transform="rotate(${rot} ${x + w / 2} ${y + h / 2})"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="#140c26" stroke="${c}" stroke-width="5" filter="url(#na-g)"/><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="none" stroke="${shade(c, 0.6)}" stroke-width="2"/><text x="${x + w / 2}" y="${y + h * 0.68}" font-family="Arial Black, Arial, sans-serif" font-size="${h * 0.5}" font-weight="900" text-anchor="middle" fill="${shade(c, 0.5)}" stroke="${c}" stroke-width="1.5">${text}</text></g>`;
  s += sign(30, 90, 150, 60, '#ff3fd2', 'NEON', -4) + sign(40, 220, 120, 46, '#3ff0e0', '24H', 0) + sign(610, 110, 160, 62, '#ffd23f', 'RAMEN', 3) + sign(620, 250, 130, 50, '#ff3fd2', '夜市', 0);
  s += `<rect x="252" y="60" width="18" height="160" rx="4" fill="#140c26" stroke="#3ff0e0" stroke-width="4" filter="url(#na-g)"/><rect x="530" y="80" width="18" height="140" rx="4" fill="#140c26" stroke="#ff3fd2" stroke-width="4" filter="url(#na-g)"/>`;
  // Cables.
  s += `<path d="M200 40 Q400 120 600 30 M220 70 Q420 160 580 60" stroke="#0c0818" stroke-width="3" fill="none"/>`;
  // Wet ground with reflections.
  s += `<path d="M0 470 L800 470 L800 600 L0 600 Z" fill="url(#na-wet)"/>`;
  s += `<g opacity="0.55" filter="url(#na-g2)"><rect x="40" y="490" width="130" height="80" fill="#ff3fd2"/><rect x="620" y="490" width="140" height="70" fill="#ffd23f"/><rect x="300" y="500" width="200" height="40" fill="#3ff0e0"/></g>`;
  for (let i = 0; i < 30; i++) s += `<path d="M${n(r() * W)} ${n(480 + r() * 120)} l${n(20 + r() * 40)} 0" stroke="${['#ff4fe0', '#3ff0e0', '#ffd23f'][i % 3]}" stroke-width="2" opacity="0.6"/>`;
  // Steam.
  s += `<g opacity="0.35" filter="url(#na-g2)">${cloud(330, 440, 1.6, '#c8b8ff')}${cloud(520, 420, 1.2, '#ffc8f0')}</g>`;
  return svgDoc(W, H, s, defs);
}

// ---------------------------------------------------------------- panel effects (panel space, opaque)

function speedRadial(): string {
  const r = rng(61);
  const defs = rad('sr-bg', [[0, '#ffffff'], [0.3, '#fff4c8'], [0.7, '#6fc8ff'], [1, '#2a4fd0']]);
  let rays = '';
  const cx = FW / 2;
  const cy = FH / 2;
  for (let i = 0; i < 160; i++) {
    const a = r() * Math.PI * 2;
    const w = 0.004 + r() * 0.014;
    const inner = 170 + r() * 160;
    const R = 1200;
    rays += `M${n(cx + Math.cos(a) * inner)} ${n(cy + Math.sin(a) * inner)} L${n(cx + Math.cos(a - w) * R)} ${n(cy + Math.sin(a - w) * R)} L${n(cx + Math.cos(a + w) * R)} ${n(cy + Math.sin(a + w) * R)} Z `;
  }
  return svgDoc(FW, FH, `<rect width="${FW}" height="${FH}" fill="url(#sr-bg)"/><path d="${rays}" fill="#14204a" opacity="0.8"/>`, defs);
}

function speedHorizontal(): string {
  const r = rng(67);
  const defs = lin('sh-bg', [[0, '#ff7a4f'], [0.5, '#ffd06a'], [1, '#ff4f7a']], 1, 0);
  let lines = '';
  for (let i = 0; i < 140; i++) {
    const y = r() * FH;
    const x = r() * FW * 0.6;
    const len = 200 + r() * 600;
    const t = 1 + r() * 4;
    lines += `<path d="M${n(x)} ${n(y)} L${n(x + len)} ${n(y - t / 2)} L${n(x + len)} ${n(y + t / 2)} Z" fill="${r() > 0.3 ? '#ffffff' : '#8a1a3a'}" opacity="${n(0.5 + r() * 0.5)}"/>`;
  }
  return svgDoc(FW, FH, `<rect width="${FW}" height="${FH}" fill="url(#sh-bg)"/>${lines}`, defs);
}

function speedNeon(): string {
  const r = rng(69);
  const defs = lin('sn-bg', [[0, '#140a30'], [0.5, '#3a1270'], [1, '#0a1838']], 1, 0);
  let lines = '';
  for (let i = 0; i < 150; i++) {
    const y = r() * FH;
    const x = r() * FW * 0.6;
    const len = 200 + r() * 600;
    const t = 1 + r() * 4;
    lines += `<path d="M${n(x)} ${n(y)} L${n(x + len)} ${n(y - t / 2)} L${n(x + len)} ${n(y + t / 2)} Z" fill="${['#ff3fd2', '#3ff0e0', '#ffffff', '#8a5cff'][i % 4]}" opacity="${n(0.4 + r() * 0.6)}"/>`;
  }
  return svgDoc(FW, FH, `<rect width="${FW}" height="${FH}" fill="url(#sn-bg)"/>${lines}`, defs);
}

function shoujoBokeh(): string {
  const r = rng(71);
  const defs = lin('sb-bg', [[0, '#ffd1e8'], [0.5, '#ffe9f3'], [1, '#e8d6ff']]) + blur('sb-b', 3);
  let s = `<rect width="${FW}" height="${FH}" fill="url(#sb-bg)"/>`;
  let bokeh = '';
  for (let i = 0; i < 46; i++) bokeh += `<circle cx="${n(r() * FW)}" cy="${n(r() * FH)}" r="${n(18 + r() * 60)}" fill="${['#ffffff', '#ffb8d8', '#ffe3a8', '#d8c8ff'][i % 4]}" opacity="${n(0.25 + r() * 0.45)}"/>`;
  s += `<g filter="url(#sb-b)">${bokeh}</g>`;
  for (let i = 0; i < 40; i++) s += sparkle(r() * FW, r() * FH, 5 + r() * 12, '#ffffff', 0.9);
  for (let i = 0; i < 30; i++) s += petal(r() * FW, r() * FH, 1 + r() * 1.4, r() * 360, '#ffb3d1');
  return svgDoc(FW, FH, s, defs);
}

function dramatic(): string {
  const defs = lin('dr-bg', [[0, '#1a0f2e'], [0.5, '#4a2a5e'], [1, '#160c24']]) + rad('dr-v', [[0.4, '#000000', 0], [1, '#000000', 0.7]]) + lin('dr-beam', [[0, '#ffe6b8', 0.6], [1, '#ffe6b8', 0]], 0.4, 1);
  let s = `<rect width="${FW}" height="${FH}" fill="url(#dr-bg)"/>`;
  for (let i = 0; i < 6; i++) s += `<path d="M${120 + i * 110} -20 L${200 + i * 110} -20 L${420 + i * 60} ${FH} L${300 + i * 60} ${FH} Z" fill="url(#dr-beam)" opacity="${0.25 + (i % 2) * 0.2}"/>`;
  const r = rng(73);
  for (let i = 0; i < 60; i++) s += `<circle cx="${n(r() * FW)}" cy="${n(r() * FH)}" r="${n(1 + r() * 2.4)}" fill="#ffe6b8" opacity="${n(0.3 + r() * 0.6)}"/>`;
  s += `<rect width="${FW}" height="${FH}" fill="url(#dr-v)"/>`;
  return svgDoc(FW, FH, s, defs);
}

function goldenGlow(): string {
  const r = rng(79);
  const defs = rad('gg-bg', [[0, '#ffffff'], [0.25, '#fff3b0'], [0.6, '#ffc94f'], [1, '#e8873a']], 0.5, 0.45, 0.7);
  let s = `<rect width="${FW}" height="${FH}" fill="url(#gg-bg)"/>`;
  let rays = '';
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    rays += `M400 495 L${n(400 + Math.cos(a - 0.03) * 1400)} ${n(495 + Math.sin(a - 0.03) * 1400)} L${n(400 + Math.cos(a + 0.03) * 1400)} ${n(495 + Math.sin(a + 0.03) * 1400)} Z `;
  }
  s += `<path d="${rays}" fill="#ffffff" opacity="0.28"/>`;
  for (let i = 0; i < 50; i++) s += sparkle(r() * FW, r() * FH, 4 + r() * 14, i % 3 ? '#ffffff' : '#fff1a0', 0.9);
  return svgDoc(FW, FH, s, defs);
}

function impact(): string {
  const r = rng(83);
  const defs = rad('im-bg', [[0, '#ffffff'], [0.35, '#fff06a'], [0.7, '#ff8a2a'], [1, '#c0263e']]);
  const burst = (R: number, r0: number, k: number) => {
    let d = '';
    for (let i = 0; i < k * 2; i++) {
      const a = (i / (k * 2)) * Math.PI * 2;
      const rr = i % 2 ? r0 * (0.8 + r() * 0.3) : R * (0.85 + r() * 0.3);
      d += `${i ? 'L' : 'M'}${n(400 + Math.cos(a) * rr)} ${n(550 + Math.sin(a) * rr)} `;
    }
    return d + 'Z';
  };
  let lines = '';
  for (let i = 0; i < 90; i++) {
    const a = r() * Math.PI * 2;
    const w = 0.006 + r() * 0.01;
    lines += `M${n(400 + Math.cos(a) * 300)} ${n(550 + Math.sin(a) * 300)} L${n(400 + Math.cos(a - w) * 1200)} ${n(550 + Math.sin(a - w) * 1200)} L${n(400 + Math.cos(a + w) * 1200)} ${n(550 + Math.sin(a + w) * 1200)} Z `;
  }
  return svgDoc(
    FW,
    FH,
    `<rect width="${FW}" height="${FH}" fill="url(#im-bg)"/><path d="${lines}" fill="#7a1020" opacity="0.6"/><path d="${burst(420, 250, 14)}" fill="#ffd23f" opacity="0.8"/><path d="${burst(300, 170, 12)}" fill="#ffffff"/>`,
    defs,
  );
}

// ---------------------------------------------------------------- overlays (panel space, transparent)

function petalsOverlay(): string {
  const r = rng(89);
  let s = '';
  for (let i = 0; i < 60; i++) s += petal(r() * FW, r() * FH, 1 + r() * 1.8, r() * 360, ['#ffb3d1', '#ffd1e3', '#ff8fbf'][i % 3]);
  return svgDoc(FW, FH, s);
}

function sparklesOverlay(): string {
  const r = rng(97);
  let s = '';
  for (let i = 0; i < 46; i++) s += sparkle(r() * FW, r() * FH, 4 + r() * 16, i % 4 ? '#ffffff' : '#fff1a0', 0.95);
  for (let i = 0; i < 60; i++) s += `<circle cx="${n(r() * FW)}" cy="${n(r() * FH)}" r="${n(1 + r() * 2.5)}" fill="#ffffff" opacity="0.9"/>`;
  return svgDoc(FW, FH, s);
}

function flowerFrame(): string {
  const r = rng(101);
  let s = '';
  const corner = (cx: number, cy: number) => {
    let g = '';
    for (let i = 0; i < 14; i++) {
      const x = cx + (r() - 0.5) * 300;
      const y = cy + (r() - 0.5) * 260;
      g += `<ellipse cx="${n(x + 12)}" cy="${n(y + 10)}" rx="16" ry="7" fill="#6fbf7a" transform="rotate(${n(r() * 180)} ${n(x)} ${n(y)})"/>`;
      g += rose(x, y, 16 + r() * 18, ['#ff6f9a', '#ffb3cc', '#ffffff', '#ff8fb0'][i % 4]);
    }
    return g;
  };
  s += corner(40, 40) + corner(FW - 40, 60) + corner(30, FH - 50) + corner(FW - 30, FH - 40);
  for (let i = 0; i < 20; i++) s += sparkle(r() * FW, r() * FH, 4 + r() * 10, '#ffffff', 0.9);
  return svgDoc(FW, FH, s);
}

function rainOverlay(): string {
  const r = rng(103);
  let d = '';
  for (let i = 0; i < 320; i++) {
    const x = r() * (FW + 200);
    const y = r() * FH;
    const l = 30 + r() * 50;
    d += `M${n(x)} ${n(y)} l${n(-l * 0.3)} ${n(l)} `;
  }
  return svgDoc(FW, FH, `<path d="${d}" stroke="#d6f2ff" stroke-width="1.6" opacity="0.6" stroke-linecap="round"/>`);
}

function lightningOverlay(): string {
  const r = rng(107);
  const bolt = (x: number) => {
    let d = `M${x} -10`;
    let cx = x;
    for (let y = 40; y < 520; y += 40 + r() * 30) {
      cx += (r() - 0.5) * 90;
      d += ` L${n(cx)} ${n(y)}`;
    }
    return d;
  };
  const bolts = [bolt(140), bolt(520), bolt(700)];
  const defs = blur('lt-b', 6);
  let s = `<g filter="url(#lt-b)">${bolts.map((d) => `<path d="${d}" stroke="#7fdcff" stroke-width="12" fill="none"/>`).join('')}</g>`;
  s += bolts.map((d) => `<path d="${d}" stroke="#ffffff" stroke-width="3.5" fill="none" stroke-linejoin="round"/>`).join('');
  return svgDoc(FW, FH, s, defs);
}

function auraOverlay(): string {
  const r = rng(109);
  const defs = blur('au-b', 5) + lin('au-f', [[0, '#7fe8ff', 0], [0.6, '#5fb8ff', 0.6], [1, '#c8f6ff', 0.9]]);
  let flames = '';
  for (let i = 0; i < 24; i++) {
    const x = r() * FW;
    const h = 200 + r() * 450;
    const w = 30 + r() * 60;
    flames += `<path d="M${n(x - w)} ${FH} C${n(x - w)} ${n(FH - h * 0.5)} ${n(x + w * 0.4)} ${n(FH - h * 0.6)} ${n(x)} ${n(FH - h)} C${n(x + w * 0.2)} ${n(FH - h * 0.6)} ${n(x + w)} ${n(FH - h * 0.4)} ${n(x + w)} ${FH} Z" fill="url(#au-f)"/>`;
  }
  let motes = '';
  for (let i = 0; i < 50; i++) motes += `<circle cx="${n(r() * FW)}" cy="${n(FH * 0.3 + r() * FH * 0.7)}" r="${n(2 + r() * 4)}" fill="#e8fbff" opacity="0.9"/>`;
  return svgDoc(FW, FH, `<g filter="url(#au-b)" opacity="0.75">${flames}</g>${motes}`, defs);
}

function energySlash(): string {
  const defs = blur('es-b', 8) + lin('es-g', [[0, '#ffffff', 0], [0.4, '#9ff6ff'], [0.6, '#ffffff'], [1, '#ffffff', 0]], 1, 1);
  const d = 'M-40 900 C200 640 520 380 860 120 C560 420 260 700 -40 940 Z';
  return svgDoc(FW, FH, `<path d="${d}" fill="#3fe0ff" opacity="0.7" filter="url(#es-b)"/><path d="${d}" fill="url(#es-g)"/><path d="M0 890 C220 660 520 400 820 150" stroke="#ffffff" stroke-width="4" fill="none"/>`, defs);
}

function alarmOverlay(): string {
  const defs = rad('al-v', [[0.45, '#ff1f3a', 0], [1, '#ff1f3a', 0.75]]);
  let lines = '';
  for (let y = 0; y < FH; y += 8) lines += `M0 ${y} L${FW} ${y} `;
  const bracket = (x: number, y: number, sx: number, sy: number) => `<path d="M${x} ${y + sy * 60} L${x} ${y} L${x + sx * 60} ${y}" stroke="#ff4f5f" stroke-width="6" fill="none"/>`;
  return svgDoc(
    FW,
    FH,
    `<rect width="${FW}" height="${FH}" fill="url(#al-v)"/><path d="${lines}" stroke="#ff4f5f" stroke-width="1" opacity="0.15"/>${bracket(30, 30, 1, 1)}${bracket(FW - 30, 30, -1, 1)}${bracket(30, FH - 30, 1, -1)}${bracket(FW - 30, FH - 30, -1, -1)}`,
    defs,
  );
}

// ---------------------------------------------------------------- props (scene space)

function loveLetter(): string {
  return svgDoc(
    96,
    70,
    `<g transform="rotate(-8 48 35)"><rect x="6" y="12" width="84" height="50" rx="4" fill="#ffe1ec" stroke="${INK}" stroke-width="2.4"/><path d="M6 14 L48 42 L90 14" fill="none" stroke="${INK}" stroke-width="2"/><path d="M48 46 C40 38 32 44 38 52 L48 60 L58 52 C64 44 56 38 48 46 Z" fill="#ff4f7a" stroke="${INK}" stroke-width="1.6"/></g>`,
  );
}

function sword(): string {
  const defs = lin('sw-blade', [[0, '#ffffff'], [0.5, '#bff6ff'], [1, '#5fc8ff']], 1, 0) + blur('sw-b', 5);
  return svgDoc(
    80,
    320,
    `<path d="M40 6 L52 40 L50 236 L30 236 L28 40 Z" fill="#7fe8ff" opacity="0.7" filter="url(#sw-b)"/><path d="M40 6 L50 40 L48 236 L32 236 L30 40 Z" fill="url(#sw-blade)" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/><path d="M40 16 L40 230" stroke="#ffffff" stroke-width="1.6"/><path d="M10 236 L70 236 L64 250 L16 250 Z" fill="#e7bf4f" stroke="${INK}" stroke-width="2"/><rect x="33" y="250" width="14" height="52" rx="3" fill="#3a2a50" stroke="${INK}" stroke-width="2"/><circle cx="40" cy="308" r="8" fill="#3fe0ff" stroke="${INK}" stroke-width="2"/>`,
    defs,
  );
}

function roseProp(): string {
  return svgDoc(
    60,
    140,
    `<path d="M30 40 C28 70 34 100 30 136" stroke="#3f8a4a" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M31 80 C42 70 54 74 52 84 C44 88 36 86 31 80 Z" fill="#5fbf6a" stroke="${INK}" stroke-width="1.4"/>${rose(30, 28, 22, '#e8243f')}`,
  );
}

function volleyball(): string {
  return svgDoc(
    78,
    78,
    `<circle cx="39" cy="39" r="34" fill="#ffffff" stroke="${INK}" stroke-width="2.6"/><path d="M39 5 C20 24 20 54 39 73 M8 30 C28 34 52 28 70 18 M12 56 C32 50 56 54 72 64" fill="none" stroke="${INK}" stroke-width="2"/><path d="M39 5 C58 24 58 54 39 73 Z" fill="#ffd23f" opacity="0.8"/><path d="M8 30 C28 34 52 28 70 18 L72 30 C52 40 28 44 6 40 Z" fill="#2f6fe0" opacity="0.8"/>`,
  );
}

function dataChip(): string {
  const defs = blur('dc-b', 4);
  return svgDoc(
    70,
    52,
    `<rect x="8" y="8" width="54" height="36" rx="6" fill="#3ff0e0" opacity="0.8" filter="url(#dc-b)"/><rect x="10" y="10" width="50" height="32" rx="5" fill="#1d1b2e" stroke="${INK}" stroke-width="2"/><path d="M16 18 L30 18 L34 24 L54 24 M16 34 L40 34 L44 28" stroke="#3ff0e0" stroke-width="2" fill="none"/><rect x="44" y="14" width="10" height="8" fill="#ff3fd2"/>`,
    defs,
  );
}

function gateBeast(): string {
  const defs = rad('gb-body', [[0, '#3a1a5a'], [1, '#120824']]) + blur('gb-b', 6);
  const s =
    `<path d="M60 380 C40 300 60 220 110 170 C90 120 120 60 170 60 C190 30 230 30 250 60 C300 60 330 120 310 170 C360 220 380 300 360 380 Z" fill="url(#gb-body)" stroke="#8a5cff" stroke-width="3"/>` +
    `<path d="M150 70 C120 30 100 20 80 -0 C110 30 120 60 140 90 Z M270 70 C300 30 320 20 340 0 C310 30 300 60 280 90 Z" fill="#2a1240" stroke="#8a5cff" stroke-width="3" transform="translate(0 20)"/>` +
    `<ellipse cx="175" cy="135" rx="20" ry="9" fill="#ff3f5f" filter="url(#gb-b)"/><ellipse cx="245" cy="135" rx="20" ry="9" fill="#ff3f5f" filter="url(#gb-b)"/><ellipse cx="175" cy="135" rx="13" ry="5" fill="#fff0a0"/><ellipse cx="245" cy="135" rx="13" ry="5" fill="#fff0a0"/>` +
    `<path d="M170 190 L185 220 L200 192 L215 222 L230 192 L245 220 L258 190 C240 240 190 240 170 190 Z" fill="#ffffff" stroke="${INK}" stroke-width="2"/>` +
    `<path d="M70 300 L30 360 L60 352 L50 384 L84 350 M350 300 L390 360 L360 352 L370 384 L336 350" stroke="#e8e0ff" stroke-width="5" fill="none" stroke-linejoin="round"/>` +
    `<path d="M120 230 C150 260 190 270 210 300 M300 230 C270 260 230 270 210 300" stroke="#8a5cff" stroke-width="3" fill="none" opacity="0.8"/>`;
  return svgDoc(420, 390, s, defs);
}

export const ART: ArtPiece[] = [
  { key: 'rooftop-sunset', kind: 'backdrop', name: 'School rooftop at sunset', hint: 'Pink-gold sky, skyline and cherry blossoms', width: W, height: H, svg: rooftopSunset() },
  { key: 'gate-night', kind: 'backdrop', name: 'Dungeon gate at night', hint: 'A glowing portal over a ruined city', width: W, height: H, svg: gateNight() },
  { key: 'palace-garden', kind: 'backdrop', name: 'Palace rose garden', hint: 'White palace, roses and a fountain', width: W, height: H, svg: palaceGarden() },
  { key: 'gym-court', kind: 'backdrop', name: 'Gym court', hint: 'Volleyball net, banners and window light', width: W, height: H, svg: gymCourt() },
  { key: 'neon-alley', kind: 'backdrop', name: 'Neon alley', hint: 'Rain-wet street under neon signs', width: W, height: H, svg: neonAlley() },
  { key: 'fx-speed-radial', kind: 'effect', name: 'Focus lines', hint: 'Radial speed lines for a big moment', width: FW, height: FH, svg: speedRadial() },
  { key: 'fx-speed-horizontal', kind: 'effect', name: 'Speed lines', hint: 'Horizontal motion streaks', width: FW, height: FH, svg: speedHorizontal() },
  { key: 'fx-speed-neon', kind: 'effect', name: 'Neon speed lines', hint: 'Magenta and cyan streaks at night', width: FW, height: FH, svg: speedNeon() },
  { key: 'fx-shoujo-bokeh', kind: 'effect', name: 'Romance bokeh', hint: 'Soft pink light, sparkles and petals', width: FW, height: FH, svg: shoujoBokeh() },
  { key: 'fx-dramatic', kind: 'effect', name: 'Dramatic light', hint: 'Dark flashback tone with light beams', width: FW, height: FH, svg: dramatic() },
  { key: 'fx-golden-glow', kind: 'effect', name: 'Golden glow', hint: 'Radiant rays for a reveal', width: FW, height: FH, svg: goldenGlow() },
  { key: 'fx-impact', kind: 'effect', name: 'Impact burst', hint: 'Explosive starburst', width: FW, height: FH, svg: impact() },
  { key: 'ov-petals', kind: 'overlay', name: 'Falling petals', hint: 'Cherry petals over the art', width: FW, height: FH, svg: petalsOverlay() },
  { key: 'ov-sparkles', kind: 'overlay', name: 'Sparkles', hint: 'Twinkles and light dots', width: FW, height: FH, svg: sparklesOverlay(), blend: 'screen' },
  { key: 'ov-flower-frame', kind: 'overlay', name: 'Flower frame', hint: 'Roses in the corners', width: FW, height: FH, svg: flowerFrame() },
  { key: 'ov-rain', kind: 'overlay', name: 'Rain', hint: 'Diagonal rain streaks', width: FW, height: FH, svg: rainOverlay() },
  { key: 'ov-lightning', kind: 'overlay', name: 'Lightning', hint: 'Electric bolts from above', width: FW, height: FH, svg: lightningOverlay(), blend: 'screen' },
  { key: 'ov-aura', kind: 'overlay', name: 'Power aura', hint: 'Rising blue energy', width: FW, height: FH, svg: auraOverlay(), blend: 'screen' },
  { key: 'ov-energy-slash', kind: 'overlay', name: 'Energy slash', hint: 'A glowing sword arc', width: FW, height: FH, svg: energySlash(), blend: 'screen' },
  { key: 'ov-alarm', kind: 'overlay', name: 'Alarm', hint: 'Red warning vignette', width: FW, height: FH, svg: alarmOverlay() },
  { key: 'prop-love-letter', kind: 'prop', name: 'Love letter', hint: 'Pink envelope with a heart seal', width: 96, height: 70, svg: loveLetter(), hand: { x: 20, y: 52 } },
  { key: 'prop-sword', kind: 'prop', name: 'Glowing sword', hint: 'Held by the grip', width: 80, height: 320, svg: sword(), hand: { x: 40, y: 272 } },
  { key: 'prop-rose', kind: 'prop', name: 'Red rose', hint: 'Held by the stem', width: 60, height: 140, svg: roseProp(), hand: { x: 31, y: 112 } },
  { key: 'prop-volleyball', kind: 'prop', name: 'Volleyball', hint: 'Balanced on the hand', width: 78, height: 78, svg: volleyball(), hand: { x: 39, y: 70 } },
  { key: 'prop-data-chip', kind: 'prop', name: 'Data chip', hint: 'Glowing memory chip', width: 70, height: 52, svg: dataChip(), hand: { x: 20, y: 40 } },
  { key: 'creature-gate-beast', kind: 'creature', name: 'Gate beast', hint: 'A shadow monster with glowing eyes', width: 420, height: 390, svg: gateBeast() },
];

export const artByKey = (key: string) => ART.find((a) => a.key === key);
