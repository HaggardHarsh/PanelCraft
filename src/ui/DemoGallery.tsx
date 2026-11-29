import { BookOpen, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AssetStore } from '../app/store';
import { buildRenderPlan } from '../render/plan';
import { metrics, type RenderService } from '../render/service';
import { Modal } from './common';

type Info = { key: string; title: string; genre: string; blurb: string; cover: number; accent: string };

/** Demo comics, shown only when the author asks for them. Opening one creates a new comic. */
export function DemoGallery({ renderer, assets, onOpen, onClose }: { renderer: RenderService; assets: AssetStore; onOpen: (key: string) => Promise<void>; onClose: () => void }) {
  const [demos, setDemos] = useState<Info[] | null>(null);
  const [covers, setCovers] = useState<Record<string, string>>({});
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const urls: string[] = [];
    void (async () => {
      const mod = await import('../assets/demos');
      if (!live) return;
      setDemos(mod.DEMOS);
      for (const d of mod.DEMOS) {
        try {
          const { project, blobs } = await mod.buildDemo(d.key);
          assets.addAll(blobs, 'session');
          const bmp = await renderer.render(buildRenderPlan(project, mod.coverPanelId(project, d), metrics()), { scale: 0.5, paper: '#ffffff', border: true });
          const c = document.createElement('canvas');
          c.width = bmp.width;
          c.height = bmp.height;
          c.getContext('2d')!.drawImage(bmp, 0, 0);
          const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/webp', 0.85));
          if (!live || !blob) return;
          const url = URL.createObjectURL(blob);
          urls.push(url);
          setCovers((m) => ({ ...m, [d.key]: url }));
        } catch (e) {
          if (live) setError(e instanceof Error ? e.message : String(e));
        }
      }
    })();
    return () => {
      live = false;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [assets, renderer]);

  return (
    <Modal title="Demo comics" onClose={onClose} size="wide">
      <p className="muted small" style={{ marginTop: 0 }}>
        Each demo opens as a new comic in your list with its own cast, backdrops and effects. Change anything; your other comics are not touched.
      </p>
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      {!demos ? (
        <p className="muted">
          <Loader2 size={14} className="spin" /> Loading demos…
        </p>
      ) : (
        <ul className="demo-grid" aria-label="Demo comics">
          {demos.map((d) => (
            <li key={d.key} className="demo-card" style={{ ['--demo-accent' as string]: d.accent }}>
              <div className="demo-cover">{covers[d.key] ? <img src={covers[d.key]} alt={`Cover panel of ${d.title}`} /> : <div className="checker demo-cover-wait" aria-label="Rendering cover" />}</div>
              <div className="demo-meta">
                <span className="demo-genre">{d.genre}</span>
                <h3>{d.title}</h3>
                <p className="small muted">{d.blurb}</p>
                <button
                  className="btn primary sm"
                  disabled={opening !== null}
                  aria-label={`Open demo ${d.title}`}
                  onClick={async () => {
                    setOpening(d.key);
                    try {
                      await onOpen(d.key);
                    } catch (e) {
                      setError(e instanceof Error ? e.message : String(e));
                      setOpening(null);
                    }
                  }}
                >
                  {opening === d.key ? <Loader2 size={13} className="spin" /> : <BookOpen size={13} />} Open demo
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
