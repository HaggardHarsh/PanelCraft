import { newId } from '../domain/commands';
import { BUILTIN_STYLES } from '../domain/defaults';
import { LEGACY_OUTPUT } from '../domain/migrate';
import { SCHEMA_VERSION, type OutputProfile, type Project } from '../domain/types';

/** A new, empty comic: one chapter with one empty scene, no cast and no artwork. */
export function createBlankProject(title = 'Untitled comic', output: OutputProfile = LEGACY_OUTPUT): Project {
  return {
    schemaVersion: SCHEMA_VERSION,
    id: newId('proj'),
    title,
    revision: 0,
    canvas: { density: 2 },
    output: structuredClone(output),
    chapterOrder: ['ch_1'],
    chapters: { ch_1: { id: 'ch_1', title: 'Chapter 1', sceneIds: ['sc_1'] } },
    scenes: { sc_1: { id: 'sc_1', chapterId: 'ch_1', title: 'Scene 1', locationId: null, beatIds: [], defaultLooks: {}, initialProps: {} } },
    beats: {},
    lines: {},
    panels: {},
    characters: {},
    references: {},
    variants: {},
    drafts: {},
    props: {},
    locations: {},
    continuity: {},
    styles: structuredClone(BUILTIN_STYLES),
    printLayouts: {},
    assets: {},
  };
}
