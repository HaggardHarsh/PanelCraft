import type { Project } from '../domain/types';

/** All asset hashes the document actually references. */
export function referencedAssets(p: Project): Set<string> {
  const s = new Set<string>();
  if (p.scene.backgroundAsset) s.add(p.scene.backgroundAsset);
  if (p.scene.propAsset) s.add(p.scene.propAsset);
  for (const c of Object.values(p.characters))
    for (const h of [...Object.values(c.art.heads), ...Object.values(c.art.bodies), ...Object.values(c.art.complete)]) s.add(h);
  for (const panel of Object.values(p.panels)) for (const e of panel.elements) s.add(e.asset);
  return s;
}
