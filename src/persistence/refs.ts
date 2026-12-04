import { walkLayers } from '../domain/schema';
import type { Layer, Project } from '../domain/types';

function layerBlobs(layers: Layer[], images: Set<string>, tiles: Set<string>) {
  walkLayers(layers, (l) => {
    if ((l.kind === 'image' || l.kind === 'background') && l.asset) images.add(l.asset);
    if (l.kind === 'paint') for (const h of Object.values(l.tiles)) tiles.add(h);
    if (l.mask) for (const h of Object.values(l.mask.tiles)) tiles.add(h);
  });
}

/** Image assets and raster tiles the document references (including library snapshots and drafts). */
export function referencedBlobs(p: Project): { images: Set<string>; tiles: Set<string> } {
  const images = new Set<string>();
  const tiles = new Set<string>();
  for (const loc of Object.values(p.locations)) if (loc.backgroundAsset) images.add(loc.backgroundAsset);
  for (const pr of Object.values(p.props)) if (pr.asset) images.add(pr.asset);
  for (const r of Object.values(p.references)) {
    images.add(r.asset);
    if (r.snapshot) layerBlobs(r.snapshot.layers, images, tiles);
  }
  for (const v of Object.values(p.variants)) {
    if (v.art.kind === 'modular') {
      images.add(v.art.head);
      images.add(v.art.body);
    } else images.add(v.art.asset);
    if (v.snapshot) layerBlobs(v.snapshot.layers, images, tiles);
  }
  for (const d of Object.values(p.drafts)) {
    if (d.resultAsset) images.add(d.resultAsset);
    for (const h of d.candidates ?? []) images.add(h);
    for (const h of d.inputAssets) images.add(h);
    if (d.request.maskAsset) images.add(d.request.maskAsset);
    if (d.request.sourceAsset) images.add(d.request.sourceAsset);
  }
  for (const panel of Object.values(p.panels)) layerBlobs(panel.layers, images, tiles);
  return { images, tiles };
}

export function referencedAssets(p: Project): Set<string> {
  return referencedBlobs(p).images;
}
