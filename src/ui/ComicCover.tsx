import { useEffect, useRef, useState } from 'react';
import type { AssetStore } from '../app/store';
import { validateProject } from '../domain/schema';
import { readingOrder } from '../domain/resolve';
import { db } from '../persistence/db';
import { buildRenderPlan } from '../render/plan';
import { metrics, type RenderService } from '../render/service';
import { PanelThumb } from './common';
import type { Project } from '../domain/types';

export function ComicCover({ id, title, assets, renderer }: { id: string; title: string; assets: AssetStore; renderer: RenderService }) {
  const ref = useRef<HTMLDivElement>(null);
  const [cover, setCover] = useState<{ project: Project; panelId: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    async function load() {
      const row = await db.projects.get(id);
      if (!row || cancelled) return;
      const result = validateProject(row.doc);
      if (!result.ok) return;
      const project = result.project;
      const panelId = readingOrder(project)[0];
      if (!panelId) return;
      const plan = buildRenderPlan(project, panelId, metrics());
      const missing = [...plan.assets, ...plan.tiles].filter((hash) => !assets.get(hash));
      const blobs = await db.blobs.bulkGet(missing);
      if (cancelled) return;
      for (const b of blobs) if (b) assets.add(b.hash, b.blob, 'stored');
      setCover({ project, panelId });
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        observer.disconnect();
        void load().catch(() => {});
      }
    });
    observer.observe(ref.current!);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [id, assets]);
  return (
    <div ref={ref} className="comic-cover" aria-hidden="true">
      {cover ? <PanelThumb {...cover} renderer={renderer} width={360} alt="" /> : <span>{title}</span>}
    </div>
  );
}
