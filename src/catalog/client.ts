// Open artwork catalog client: manifest, verified downloads, offline packs, insertion and credits.
import { newId, type Command } from '../domain/commands';
import { artInsertIndex, findLayerWhere, panelImageLayer } from '../domain/layers';
import { layerBase, lookKey, SCENE_HEIGHT, SCENE_WIDTH, type AssetLicense, type AssetMeta, type ID, type Project } from '../domain/types';
import { sha256Hex } from '../persistence/hash';
import type { CatalogArt, CatalogEntry, CatalogKitVariant, CatalogManifest } from './types';

const BASE = '/catalog/';
/** Not prefixed "panelcraft-", so app updates (which clear old app caches) keep downloaded packs. */
export const PACK_CACHE = 'pc-catalog-packs';

let manifest: Promise<CatalogManifest> | null = null;
export function loadManifest(): Promise<CatalogManifest> {
  manifest ??= fetch(`${BASE}manifest.json`).then(async (r) => {
    if (!r.ok) throw new Error(`The artwork catalog could not be loaded (${r.status}).`);
    const m = (await r.json()) as CatalogManifest;
    if (m.schema !== 1) throw new Error('This artwork catalog needs a newer version of PanelCraft.');
    return m;
  });
  manifest.catch(() => (manifest = null));
  return manifest;
}

export const thumbUrl = (e: CatalogEntry) => BASE + e.thumb;

async function fetchCached(url: string): Promise<Response> {
  if (typeof caches !== 'undefined') {
    const hit = await caches.match(url, { ignoreVary: true });
    if (hit) return hit;
  }
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Artwork download failed (${r.status}).`);
  return r;
}

/** Download one art file and check it against the manifest hash before it can enter a project. */
export async function fetchArt(art: CatalogArt): Promise<Blob> {
  const r = await fetchCached(BASE + art.file);
  const bytes = new Uint8Array(await r.arrayBuffer());
  if ((await sha256Hex(bytes)) !== art.sha256) throw new Error('A downloaded artwork file did not match the catalog. Nothing was inserted.');
  return new Blob([bytes as BlobPart], { type: art.mime });
}

export const entryArts = (e: CatalogEntry): CatalogArt[] => (e.art ? [e.art] : (e.kit?.variants.map((v) => v.art) ?? []));

/** Keep a whole pack (art and previews) for offline use. */
export async function downloadPack(m: CatalogManifest, packId: string, progress: (done: number, total: number) => void = () => {}) {
  const pack = m.packs.find((p) => p.id === packId);
  if (!pack) throw new Error('Unknown pack.');
  const cache = await caches.open(PACK_CACHE);
  const entries = m.entries.filter((e) => pack.entryIds.includes(e.id));
  const urls = [`${BASE}manifest.json`, ...entries.flatMap((e) => [BASE + e.thumb, ...entryArts(e).map((a) => BASE + a.file)])];
  let done = 0;
  for (const u of urls) {
    if (!(await cache.match(u))) await cache.add(u);
    progress(++done, urls.length);
  }
  localStorage.setItem(`pc.pack.${packId}`, m.version);
}

export async function isPackOffline(packId: string): Promise<boolean> {
  return typeof caches !== 'undefined' && !!localStorage.getItem(`pc.pack.${packId}`) && (await caches.has(PACK_CACHE));
}

// ---------- Favorites (editor preference, not part of a project) ----------

const FAV_KEY = 'pc.catalog.favorites';
export function favorites(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(FAV_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}
export function toggleFavorite(id: string): Set<string> {
  const f = favorites();
  if (f.has(id)) f.delete(id);
  else f.add(id);
  localStorage.setItem(FAV_KEY, JSON.stringify([...f]));
  return f;
}

// ---------- Insertion ----------

export function licenseFor(m: CatalogManifest, e: CatalogEntry): AssetLicense {
  const s = m.sources[e.sourceId];
  return {
    catalogEntryId: e.id,
    catalogVersion: m.version,
    sourceId: s.id,
    title: s.title.slice(0, 400),
    creator: s.creator.slice(0, 400),
    creatorUrl: s.creatorUrl,
    sourceUrl: s.sourceUrl,
    license: s.license,
    licenseUrl: s.licenseUrl,
    attributionText: s.attributionText,
    modifications: e.modifications.slice(0, 2000),
  };
}

function assetMeta(m: CatalogManifest, e: CatalogEntry, art: CatalogArt, role: AssetMeta['role'], name = e.name): AssetMeta {
  const anchors: AssetMeta['anchors'] = {};
  if (art.anchors.hand) anchors.hand = { ...art.anchors.hand };
  if (art.anchors.feet) anchors.feet = { ...art.anchors.feet };
  return { hash: art.sha256, role, mime: art.mime, width: art.width, height: art.height, name: name.slice(0, 200), provenance: `${m.sources[e.sourceId].creator} · ${m.sources[e.sourceId].license}`.slice(0, 500), anchors, ...(role === 'figure' ? { facing: 'right' as const } : {}), license: licenseFor(m, e) };
}

const reg = (p: Project, meta: AssetMeta): Command[] => (p.assets[meta.hash] ? [] : [{ type: 'registerAsset', meta }]);

export interface InsertTarget {
  castTarget?: { characterId: ID; instanceId: ID };
  asImageLayer?: boolean;
  backdropScope?: 'panel' | 'scene' | 'layer';
  sceneId: ID;
  panelId: ID | null;
}

/** Height of a placed figure in scene units (matches the bundled cast). */
const FIGURE_HEIGHT = 470;

/**
 * Commands that put a catalog entry into the project. The caller downloads the blobs (fetchArt) and
 * adds them to the session store first. Licence records are copied onto every registered asset.
 */
export function catalogInsertCommands(p: Project, m: CatalogManifest, e: CatalogEntry, t: InsertTarget, variant?: CatalogKitVariant): { label: string; commands: Command[] } {
  const scene = p.scenes[t.sceneId];
  if (t.castTarget && (e.category !== 'character' || t.asImageLayer)) throw new Error('Choose a character kit for this cast member.');
  if (t.asImageLayer || (e.category === 'background' && t.backdropScope === 'layer')) {
    if (!t.panelId) throw new Error('Select a panel first.');
    const panel = p.panels[t.panelId];
    const art = variant?.art ?? e.art ?? e.kit!.variants[0].art;
    const meta = assetMeta(m, e, art, e.category === 'background' ? 'background' : 'image');
    const layer = panelImageLayer(newId('ly'), meta, panel.height);
    return { label: `Image layer: ${e.name}`, commands: [...reg(p, meta), { type: 'addLayer', panelId: panel.id, layer, index: artInsertIndex(panel.layers) }] };
  }
  if (e.category === 'background') {
    const meta = assetMeta(m, e, e.art!, 'background');
    if (t.panelId && t.backdropScope !== 'scene') {
      return { label: `Panel backdrop: ${e.name}`, commands: [...reg(p, meta), { type: 'setPanelBackdrop', panelId: t.panelId, asset: meta.hash }] };
    }
    return { label: `Backdrop: ${e.name}`, commands: [...reg(p, meta), { type: 'setSceneBackdrop', sceneId: scene.id, backgroundAsset: meta.hash, scope: 'scene', name: scene.locationId ? undefined : e.name }] };
  }
  if (e.category === 'prop') {
    const meta = assetMeta(m, e, e.art!, 'prop');
    const propId = newId('prop');
    const cmds: Command[] = [...reg(p, meta), { type: 'addProp', id: propId, name: e.name, asset: meta.hash }];
    if (t.panelId) cmds.push({ type: 'setInitialProp', sceneId: scene.id, propId, holder: p.panels[t.panelId].characters[0]?.characterId ?? null }, { type: 'placeProp', panelId: t.panelId, propId });
    else cmds.push({ type: 'setInitialProp', sceneId: scene.id, propId, holder: null });
    return { label: `Add ${e.name}`, commands: cmds };
  }
  if (e.category === 'character') {
    const kit = e.kit!;
    const metas = kit.variants.map((v) => assetMeta(m, e, v.art, 'figure', `${e.name} — ${v.name}`));
    const charId = newId('char');
    const look = (v: CatalogKitVariant) => ({ outfit: v.outfit, pose: v.pose, expression: v.expression, view: 'front' });
    const art = (meta: AssetMeta) => ({ kind: 'figure' as const, asset: meta.hash, feet: meta.anchors.feet ?? { x: meta.width / 2, y: meta.height } });
    const provenance = { kind: 'uploaded' as const, note: `Catalog ${e.id} (${m.sources[e.sourceId].license})` };
    if (t.castTarget && t.panelId) {
      const { characterId, instanceId } = t.castTarget;
      const selected = variant ?? kit.variants[0];
      const commands: Command[] = metas.flatMap(meta => reg(p, meta));
      const panelId = t.panelId;
      const known = Object.values(p.variants).filter(v => v.characterId === characterId && !v.panelOnly);
      const versionIds = kit.variants.map((v, i) => {
        const kitLook = look(v);
        const previous = known.find(item => item.art.kind === 'figure' && item.art.asset === metas[i].hash && lookKey(item.look) === lookKey(kitLook));
        const id = previous?.id ?? newId('var');
        if (!previous) commands.push({
          type: 'addVariant',
          variant: { id, characterId, name: v.name, look: kitLook, art: art(metas[i]), snapshot: null, provenance },
        });
        commands.push({ type: 'pinVariant', panelId, instanceId, variantId: id });
        return id;
      });
      commands.push({ type: 'setLook', panelId, instanceId, look: look(selected), pin: versionIds[kit.variants.indexOf(selected)] });
      return { label: 'Use ' + e.name + ' for ' + p.characters[characterId].name, commands };
    }
    const cmds: Command[] = [
      ...metas.flatMap((meta) => reg(p, meta)),
      {
        type: 'createCharacter',
        character: { id: charId, name: e.name, notes: `From the open artwork catalog: ${m.sources[e.sourceId].title}.`, traits: [], swatches: [] },
        reference: { view: 'front', name: 'Catalog art', asset: metas[0].hash, snapshot: null },
        variant: { name: kit.variants[0].name, look: look(kit.variants[0]), art: art(metas[0]), snapshot: null, provenance },
      },
      ...kit.variants.slice(1).map((v, i): Command => ({ type: 'addVariant', variant: { characterId: charId, name: v.name, look: look(v), art: art(metas[i + 1]), snapshot: null, provenance } })),
    ];
    if (t.panelId) {
      const instanceId = newId('ci');
      const pick = variant ? kit.variants.indexOf(variant) : 0;
      cmds.push({ type: 'placeCharacter', panelId: t.panelId, characterId: charId, instanceId, scale: Math.min(1, FIGURE_HEIGHT / metas[Math.max(0, pick)].height) });
      if (pick > 0) cmds.push({ type: 'setLook', panelId: t.panelId, instanceId, look: look(kit.variants[pick]) });
    }
    return { label: `Add ${e.name} to the cast`, commands: cmds };
  }
  // Creatures (scene images), effects, lettering and textures (panel layers).
  if (!t.panelId) throw new Error('Select a panel first.');
  const panel = p.panels[t.panelId];
  const a = variant?.art ?? e.art ?? e.kit!.variants[0].art;
  const meta = assetMeta(m, e, a, 'image');
  const layerId = newId('ly');
  if (e.category === 'creature') {
    const s = Math.min(1, (SCENE_HEIGHT * 0.75) / a.height, (SCENE_WIDTH * 0.6) / a.width);
    const layer = { ...layerBase(layerId, e.name), kind: 'image' as const, asset: meta.hash, space: 'scene' as const, x: SCENE_WIDTH * 0.62, y: SCENE_HEIGHT - 30 - (a.height * s) / 2, scale: s, rotation: 0, flipX: false };
    return { label: `Add ${e.name}`, commands: [...reg(p, meta), { type: 'addLayer', panelId: panel.id, layer, index: artInsertIndex(panel.layers) }] };
  }
  const cover = e.category === 'texture';
  const scale = cover ? Math.max(800 / a.width, panel.height / a.height) : Math.min(1, 400 / a.width, (panel.height * 0.6) / a.height);
  const layer = { ...layerBase(layerId, e.name), kind: 'image' as const, asset: meta.hash, space: 'panel' as const, x: 400, y: panel.height / 2, scale, rotation: 0, flipX: false, ...(cover ? { blend: 'multiply' as const } : {}) };
  const bg = panel.layers.findIndex((l) => l.kind === 'background');
  return { label: `${e.category === 'effect' ? 'Effect' : cover ? 'Texture' : 'Lettering art'}: ${e.name}`, commands: [...reg(p, meta), { type: 'addLayer', panelId: panel.id, layer, index: cover ? bg + 1 : artInsertIndex(panel.layers) }] };
}

// ---------- Credits ----------

export interface Credit {
  sourceId: string;
  title: string;
  creator: string;
  sourceUrl: string;
  license: string;
  licenseUrl: string;
  attributionText: string | null;
  modifications: string[];
  attributionRequired: boolean;
  shareAlike: boolean;
}

/** Credits for catalog artwork used in the project (or only in `panelIds`), one per source. */
export function projectCredits(p: Project, panelIds?: ID[]): Credit[] {
  const used = panelIds ? usedHashes(p, panelIds) : null;
  const by = new Map<string, Credit>();
  for (const a of Object.values(p.assets)) {
    const l = a.license;
    if (!l || (used && !used.has(a.hash))) continue;
    const c = by.get(l.sourceId) ?? { sourceId: l.sourceId, title: l.title, creator: l.creator, sourceUrl: l.sourceUrl, license: l.license, licenseUrl: l.licenseUrl, attributionText: l.attributionText, modifications: [], attributionRequired: l.license.startsWith('CC-BY'), shareAlike: l.license.startsWith('CC-BY-SA') };
    if (!c.modifications.includes(l.modifications)) c.modifications.push(l.modifications);
    by.set(l.sourceId, c);
  }
  return [...by.values()].sort((a, b) => Number(b.attributionRequired) - Number(a.attributionRequired) || a.title.localeCompare(b.title));
}

function usedHashes(p: Project, panelIds: ID[]): Set<string> {
  const s = new Set<string>();
  const json = JSON.stringify(panelIds.map((id) => p.panels[id]));
  for (const h of Object.keys(p.assets)) if (json.includes(h)) s.add(h);
  for (const id of panelIds) {
    const panel = p.panels[id];
    if (!panel) continue;
    const loc = Object.values(p.scenes).find((sc) => sc.beatIds.includes(panel.beatId))?.locationId;
    const bg = loc ? p.locations[loc]?.backgroundAsset : null;
    const layer = findLayerWhere(panel.layers, (l) => l.kind === 'background');
    if (bg && layer?.kind === 'background' && !layer.asset) s.add(bg);
    for (const pid of Object.keys(panel.props)) if (p.props[pid]?.asset) s.add(p.props[pid].asset!);
    for (const inst of panel.characters) for (const v of Object.values(p.variants)) if (v.characterId === inst.characterId && v.art.kind === 'figure') s.add(v.art.asset);
  }
  return s;
}

export function creditsText(title: string, credits: Credit[]): string {
  if (!credits.length) return '';
  const lines = [`Artwork credits for “${title}”`, ''];
  for (const c of credits) {
    lines.push(c.attributionText ?? `“${c.title}” by ${c.creator} (${c.license === 'public-domain' ? 'public domain' : c.license.replace('-1.0', ' 1.0')}), ${c.sourceUrl}`);
    if (c.shareAlike) lines.push(`  ShareAlike: works that adapt this art must be shared under ${c.license.replace('CC-BY-SA-', 'CC BY-SA ')} or a compatible licence.`);
    lines.push(`  Licence: ${c.licenseUrl}`);
    if (c.modifications.length) lines.push(`  Changes: ${c.modifications.join(' ')}`);
  }
  lines.push('', 'Created with PanelCraft Studio.');
  return lines.join('\n') + '\n';
}
