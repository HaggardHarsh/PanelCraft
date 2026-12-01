import { createFromPreset } from '../publish/presets';
import { CURATED, FEATURED_KEYS } from './curated';
import { executeCommand, newId, type Command } from '../domain/commands';
import { layerBase, type AssetMeta, type Project } from '../domain/types';
import { sha256Hex } from '../persistence/hash';
import { autoLayout } from '../publish/print';

export const FEATURE_TITLE = 'Before the wave';
export const FEATURE_LINES = ['At first light, the water was still.', 'Do you hear that?', 'Hold fast!'];
export type CuratedArt = (typeof CURATED)[number];

export async function loadCurated(piece: CuratedArt) {
  const response = await fetch(piece.image);
  if (!response.ok) throw new Error('This artwork could not be loaded. Reconnect and try again.');
  const blob = await response.blob();
  const hash = await sha256Hex(await blob.arrayBuffer());
  const meta: AssetMeta = {
    hash,
    name: piece.name,
    role: 'background',
    mime: blob.type as AssetMeta['mime'],
    width: piece.width,
    height: piece.height,
    anchors: {},
    license: {
      catalogEntryId: piece.key,
      catalogVersion: '1',
      sourceId: 'met-78803',
      title: 'One Hundred Views of Mount Fuji',
      creator: piece.creator,
      creatorUrl: null,
      sourceUrl: piece.source,
      license: 'CC0-1.0',
      licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
      attributionText: null,
      modifications: piece.provenance,
    },
    provenance: piece.provenance,
  };
  return { meta, blob };
}

function apply(project: Project, command: Command) {
  const result = executeCommand(project, command);
  if (!result.ok) throw new Error(result.error);
  return result.project;
}

export async function buildFeatured(lines = FEATURE_LINES) {
  let project = createFromPreset('manga-b5', null, { title: FEATURE_TITLE });
  for (let i = 0; i < FEATURED_KEYS.length; i++) project = apply(project, { type: 'insertBeat', sceneId: 'sc_1', index: i, height: 600 });
  const layout = autoLayout(project, 'ch_1', project.output.page!, [1, 2], FEATURE_TITLE);
  project = apply(project, { type: 'upsertPrintLayout', layout: { ...layout, id: Object.keys(project.printLayouts)[0] } });
  const blobs = new Map<string, Blob>();
  const pieces = await Promise.all(FEATURED_KEYS.map((key) => loadCurated(CURATED.find((a) => a.key === key)!)));
  const speakerId = newId('char');
  for (const [index, { meta, blob }] of pieces.entries()) {
    blobs.set(meta.hash, blob);
    const beat = project.beats[project.scenes.sc_1.beatIds[index]];
    const panel = project.panels[beat.panelId];
    const commands: Command[] = [{ type: 'registerAsset', meta }];
    if (index === 1)
      commands.push({
        type: 'createCharacter',
        character: { id: speakerId, name: 'Fisher', notes: '', traits: [], swatches: [] },
        reference: { name: 'Fishing boat', view: 'front', asset: meta.hash, snapshot: null },
      });
    commands.push(
      {
        type: 'addLayer',
        panelId: panel.id,
        layer: {
          ...layerBase(newId('ly'), meta.name),
          kind: 'image',
          asset: meta.hash,
          space: 'panel',
          x: 400,
          y: panel.height / 2,
          scale: Math.max(800 / meta.width, panel.height / meta.height),
          rotation: 0,
          flipX: false,
        },
      },
      {
        type: 'addLine',
        beatId: beat.id,
        line: index ? { kind: 'dialogue', speakerId, text: lines[index] } : { kind: 'caption', text: lines[index] },
      },
    );
    project = apply(project, { type: 'batch', label: 'Prepare starter panel', commands });
  }
  return { project, blobs };
}
