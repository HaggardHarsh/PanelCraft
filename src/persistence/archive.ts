import { strFromU8, strToU8, unzip, zipSync, type Unzipped } from 'fflate';
import { newId } from '../domain/commands';
import { validateProject } from '../domain/schema';
import { SCHEMA_VERSION, type Project } from '../domain/types';
import { printScript } from '../script/parse';
import { sha256Hex } from './hash';
import { decodeDimensions, EXT, MAX_IMAGE_SIDE, sniffMime } from './images';
import { referencedAssets } from './refs';

export const ARCHIVE_MAX_COMPRESSED = 100 * 1024 * 1024;
export const ARCHIVE_MAX_EXPANDED = 200 * 1024 * 1024;
export const ARCHIVE_MAX_ENTRIES = 200;

export interface Manifest {
  format: 'panelcraft';
  schemaVersion: number;
  title: string;
  revision: number;
  exportedAt: string;
  assets: { hash: string; path: string; mime: string }[];
}

/** Build a portable .panelcraft archive containing the document, every referenced asset, and a readable script. */
export async function serializeProject(project: Project, getBlob: (hash: string) => Blob | undefined): Promise<Blob> {
  const refs = referencedAssets(project);
  const doc: Project = {
    ...project,
    assets: Object.fromEntries(Object.entries(project.assets).filter(([h]) => refs.has(h))),
  };
  const files: Record<string, Uint8Array> = {};
  const manifestAssets: Manifest['assets'] = [];
  for (const h of refs) {
    const blob = getBlob(h);
    const meta = doc.assets[h];
    if (!blob || !meta) throw new Error(`Artwork “${meta?.name ?? h.slice(0, 10)}” could not be read, so the project was not exported.`);
    const path = `assets/${h}.${EXT[meta.mime] ?? 'bin'}`;
    files[path] = new Uint8Array(await blob.arrayBuffer());
    manifestAssets.push({ hash: h, path, mime: meta.mime });
  }
  const manifest: Manifest = {
    format: 'panelcraft',
    schemaVersion: SCHEMA_VERSION,
    title: project.title,
    revision: project.revision,
    exportedAt: new Date().toISOString(),
    assets: manifestAssets,
  };
  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));
  files['project.json'] = strToU8(JSON.stringify(doc));
  files['script.txt'] = strToU8(printScript(project) + '\n');
  const zipped = zipSync(files, { level: 6 });
  if (zipped.byteLength > ARCHIVE_MAX_COMPRESSED)
    throw new Error('This project is larger than the 100 MiB portable-file limit and could not be reopened. Remove unused large images.');
  return new Blob([zipped as BlobPart], { type: 'application/zip' });
}

export interface ValidatedProjectImport {
  project: Project;
  blobs: Map<string, Blob>;
}

class ImportError extends Error {}

function unzipLimited(bytes: Uint8Array): Promise<Unzipped> {
  let entries = 0;
  let expanded = 0;
  let limitError: string | null = null;
  return new Promise((resolve, reject) => {
    unzip(
      bytes,
      {
        filter(f) {
          entries++;
          expanded += f.originalSize;
          if (entries > ARCHIVE_MAX_ENTRIES) limitError = `The file has more than ${ARCHIVE_MAX_ENTRIES} entries.`;
          else if (expanded > ARCHIVE_MAX_EXPANDED) limitError = 'The file expands to more than 200 MiB.';
          return !limitError;
        },
      },
      (err, data) => {
        if (limitError) reject(new ImportError(limitError));
        else if (err) reject(new ImportError('The file is not a readable PanelCraft archive.'));
        else resolve(data);
      },
    );
  });
}

/** Validate everything before anything is stored. Returns the project under a fresh ID. */
export async function validateProjectArchive(file: Blob): Promise<ValidatedProjectImport> {
  if (file.size > ARCHIVE_MAX_COMPRESSED) throw new ImportError('The file is larger than the 100 MiB limit.');
  const files = await unzipLimited(new Uint8Array(await file.arrayBuffer()));
  const text = (name: string) => {
    if (!files[name]) throw new ImportError(`The archive is missing ${name}.`);
    return strFromU8(files[name]);
  };
  let manifest: Manifest;
  let raw: unknown;
  try {
    manifest = JSON.parse(text('manifest.json'));
    raw = JSON.parse(text('project.json'));
  } catch (e) {
    if (e instanceof ImportError) throw e;
    throw new ImportError('The archive contains malformed JSON.');
  }
  if (manifest.format !== 'panelcraft') throw new ImportError('This is not a PanelCraft project file.');
  const declared = Math.max(Number(manifest.schemaVersion) || 0, Number((raw as { schemaVersion?: number })?.schemaVersion) || 0);
  if (declared > SCHEMA_VERSION)
    throw new ImportError(`This file uses project format version ${declared}; this PanelCraft supports version ${SCHEMA_VERSION}.`);
  const v = validateProject(raw);
  if (!v.ok) throw new ImportError(`The project data is invalid: ${v.errors[0]}`);
  const project = v.project;

  const blobs = new Map<string, Blob>();
  for (const h of Object.keys(project.assets)) {
    const meta = project.assets[h];
    const path = `assets/${h}.${EXT[meta.mime] ?? 'bin'}`;
    const bytes = files[path];
    if (!bytes) throw new ImportError(`Artwork “${meta.name}” is missing from the archive.`);
    if ((await sha256Hex(bytes)) !== h) throw new ImportError(`Artwork “${meta.name}” does not match its recorded content hash.`);
    const mime = sniffMime(bytes);
    if (mime !== meta.mime) throw new ImportError(`Artwork “${meta.name}” is not the declared format.`);
    const blob = new Blob([bytes as BlobPart], { type: mime });
    let dims;
    try {
      dims = await decodeDimensions(blob);
    } catch {
      throw new ImportError(`Artwork “${meta.name}” could not be decoded.`);
    }
    if (dims.width > MAX_IMAGE_SIDE || dims.height > MAX_IMAGE_SIDE)
      throw new ImportError(`Artwork “${meta.name}” is larger than 4096 pixels per side.`);
    if (dims.width !== meta.width || dims.height !== meta.height)
      throw new ImportError(`Artwork “${meta.name}” has different dimensions than recorded.`);
    blobs.set(h, blob);
  }
  return { project: { ...project, id: newId('proj') }, blobs };
}
