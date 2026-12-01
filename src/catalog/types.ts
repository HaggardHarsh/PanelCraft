// Open artwork catalog: versioned manifest published under /catalog/ (public/catalog in the repo).
// Only human-made art under CC0, CC BY 3.0/4.0, CC BY-SA 3.0/4.0 or verified public domain is listed.

export const CATALOG_SCHEMA = 1;
export const ALLOWED_LICENSES = ['CC0-1.0', 'CC-BY-3.0', 'CC-BY-4.0', 'CC-BY-SA-3.0', 'CC-BY-SA-4.0', 'public-domain'] as const;
/** ShareAlike: comics that adapt this art must be shared under the same licence. */
export const isShareAlike = (l: string) => l.startsWith('CC-BY-SA');
export type CatalogLicense = (typeof ALLOWED_LICENSES)[number];
export type CatalogCategory = 'background' | 'character' | 'creature' | 'prop' | 'effect' | 'lettering' | 'texture';

export interface CatalogSource {
  id: string;
  title: string;
  creator: string;
  creatorUrl: string | null;
  /** The creator's original publication page. */
  sourceUrl: string;
  /** How the files were actually retrieved (direct, or an archive snapshot of the creator's page). */
  retrievedVia: string;
  license: CatalogLicense;
  licenseUrl: string;
  published: string;
  humanAuthorshipEvidence: string;
  /** Required credit line for CC BY sources; null for CC0 and public domain. */
  attributionText: string | null;
  /** Hashes of the creator-published files the entries were made from. */
  files: { name: string; sha256: string; bytes: number }[];
}

export interface CatalogArt {
  /** Path relative to the manifest, e.g. "art/<sha256>.png". */
  file: string;
  sha256: string;
  mime: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/svg+xml';
  width: number;
  height: number;
  bytes: number;
  anchors: { hand?: { x: number; y: number }; feet?: { x: number; y: number } };
}

export interface CatalogKitVariant {
  name: string;
  pose: string;
  expression: string;
  outfit: string;
  art: CatalogArt;
}

export interface CatalogEntry {
  id: string;
  pack: string;
  category: CatalogCategory;
  name: string;
  genres: string[];
  style: string;
  color: 'color' | 'mono';
  viewpoint: string | null;
  tags: string[];
  sourceId: string;
  sourceFiles: string[];
  /** What was changed from the creator's files (crop, scale, recolor, background removal). */
  modifications: string;
  thumb: string;
  attributionRequired: boolean;
  /** Single-image entries. */
  art?: CatalogArt;
  /** Character and creature kits: every pose/expression/recolor of one design. */
  kit?: { poses: string[]; expressions: string[]; outfits: string[]; singlePose: boolean; recolors: string[]; variants: CatalogKitVariant[] };
}

export interface CatalogPack {
  id: string;
  name: string;
  description: string;
  version: string;
  entryIds: string[];
  bytes: number;
}

export interface CatalogManifest {
  schema: typeof CATALOG_SCHEMA;
  version: string;
  generatedAt: string;
  packs: CatalogPack[];
  sources: Record<string, CatalogSource>;
  entries: CatalogEntry[];
}
