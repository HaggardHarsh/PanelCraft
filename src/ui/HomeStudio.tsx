import { ArrowUpRight, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { CURATED, FEATURED_KEYS } from '../assets/curated';
import { FEATURE_LINES } from '../assets/studioStarters';
import type { CatalogCategory } from '../catalog/types';
import { HOME_ART } from '../assets/homeArt';
import { layoutFrames, PAGE_LAYOUTS, PRESETS, VERTICAL_PANELS } from '../publish/presets';

export function LetteringStudio({ onOpen, onError }: { onOpen: (panel: number, lines: string[]) => Promise<void>; onError: (message: string) => void }) {
  const [panel, setPanel] = useState(2);
  const [lines, setLines] = useState(() => [...FEATURE_LINES]);
  const [busy, setBusy] = useState(false);
  async function open(index: number) {
    setBusy(true);
    try {
      await onOpen(index, lines);
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="lettering-studio" aria-label="Editable starter comic">
      <div className="lettering-desk">
        <h1>
          Before the <em>wave</em>
        </h1>
        <p>Rewrite a line in this three-panel comic. Open it in the editor to keep drawing.</p>
        <div className="lettering-input">
          <div className="line-tools">
            <label htmlFor="starter-line">{panel === 0 ? 'Caption' : 'Dialogue'}</label>
            <div role="group" aria-label="Preview a panel">
              {FEATURED_KEYS.map((key, i) => (
                <button key={key} aria-label={'Preview panel ' + (i + 1)} aria-pressed={panel === i} onClick={() => setPanel(i)}>
                  {i + 1}
                </button>
              ))}
            </div>
          </div>
          <textarea
            id="starter-line"
            rows={2}
            maxLength={100}
            value={lines[panel]}
            onChange={(e) => setLines(lines.map((text, i) => (i === panel ? e.target.value : text)))}
          />
        </div>
        <button className="btn primary start-lettering" disabled={busy} onClick={() => void open(panel)}>
          {busy ? 'Opening…' : 'Edit this comic'} <ArrowUpRight size={16} />
        </button>
      </div>
      <div className="proof-board">
        <div className="spread-panels" data-active={panel}>
          {FEATURED_KEYS.map((key, i) => {
            const art = CURATED.find((a) => a.key === key)!;
            return (
              <button
                className={'spread-panel' + (panel === i ? ' selected' : '')}
                key={key}
                disabled={busy}
                aria-label={`Edit this panel · ${i + 1} · ${art.name}`}
                onClick={() => void open(i)}
              >
                <img src={art.image} alt={art.name} width={art.width} height={art.height} />
                {lines[i].trim() && (
                  <span className={'spread-letter line-' + i}>
                    <span>{lines[i]}</span>
                  </span>
                )}
                <span className="proof-number" aria-hidden="true">
                  {i + 1}
                </span>
                <ArrowUpRight className="proof-open" size={19} aria-hidden="true" />
              </button>
            );
          })}
        </div>
        <div className="spread-credit">
          <span>Katsushika Hokusai · The Met</span>
          <a href="/art/CREDITS.txt" target="_blank" rel="noreferrer">
            Art credits
          </a>
        </div>
      </div>
    </section>
  );
}

const FORMATS = [
  { name: 'Manga', preset: 'manga-b5', layout: 'classic', detail: 'B5 · right to left' },
  { name: 'Manhwa', preset: 'vertical-webtoon', layout: 'episode-opener', detail: 'Vertical episode' },
  { name: 'Manhua', preset: 'manhua-pages', layout: 'dialogue', detail: 'Digital page' },
  { name: 'Western', preset: 'us-comic', layout: 'six-panel', detail: 'US comic page' },
];

function FormatMark({ preset, layout }: { preset: string; layout: string }) {
  const output = PRESETS.find((p) => p.id === preset)!.output;
  const t = output.page;
  const def = PAGE_LAYOUTS.find((l) => l.id === layout);
  let top = 0;
  const frames =
    t && def
      ? layoutFrames(def, t, output.reading)
      : VERTICAL_PANELS.map((p) => {
          const frame = { x: 0, y: top, w: 800, h: p.height };
          top += p.height + p.gap;
          return frame;
        });
  return (
    <svg viewBox={`0 0 ${t?.pageW ?? 800} ${t?.pageH ?? top}`} aria-hidden="true">
      {frames.map((f, i) => (
        <rect key={i} x={f.x} y={f.y} width={f.w} height={f.h} />
      ))}
    </svg>
  );
}

export function HomeTools({
  onFormat,
  onCatalog,
}: {
  onFormat: (preset: string, layout: string) => void;
  onCatalog: (category: CatalogCategory | 'all') => void;
}) {
  return (
    <div className="home-tools">
      <section aria-label="Format starters">
        <h2>Start with a format</h2>
        <div className="format-links">
          {FORMATS.map((f) => (
            <button key={f.preset} onClick={() => onFormat(f.preset, f.layout)}>
              <span className="format-mark">
                <FormatMark preset={f.preset} layout={f.layout} />
              </span>
              <span>
                <strong>{f.name}</strong>
                <small>{f.detail}</small>
              </span>
              <ChevronRight size={14} />
            </button>
          ))}
        </div>
      </section>
      <section aria-label="Browse human-made artwork">
        <div className="tools-heading">
          <h2>Artwork library</h2>
          <button onClick={() => onCatalog('all')}>
            Browse all <ArrowUpRight size={14} />
          </button>
        </div>
        <div className="art-doors">
          {HOME_ART.map((a) => (
            <button key={a.category} onClick={() => onCatalog(a.category)}>
              <img src={a.thumb} alt="" width={80} height={52} />
              <strong>{a.label}</strong>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
