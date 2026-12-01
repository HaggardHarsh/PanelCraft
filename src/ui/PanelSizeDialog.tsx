import { useId, useState } from 'react';
import { useEditor, type EditorStore } from '../app/store';
import type { Command } from '../domain/commands';
import { PANEL_HEIGHT_MAX, PANEL_HEIGHT_MIN, PANEL_WIDTH, type ID } from '../domain/types';
import { Modal } from './common';
import { pageFor } from './PageView';

function Dimension({
  label,
  value,
  onChange,
  min,
  max,
  increment,
  integer,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  min: number;
  max: number;
  increment: number;
  integer?: boolean;
}) {
  const id = useId();
  const number = Number(value);
  function adjust(delta: number) {
    const next = Math.max(min, Math.min(max, number + delta));
    onChange(String(Math.round(next * 100) / 100));
  }
  return (
    <div className="size-dimension">
      <label htmlFor={id}>{label}</label>
      <div className="row">
        <button type="button" className="btn" disabled={number <= min} aria-label={'Decrease ' + label} onClick={() => adjust(-increment)}>
          −
        </button>
        <input
          id={id}
          type="number"
          required
          min={min}
          max={max}
          step={integer ? 1 : 'any'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button type="button" className="btn" disabled={number >= max} aria-label={'Increase ' + label} onClick={() => adjust(increment)}>
          +
        </button>
      </div>
    </div>
  );
}

export function PanelSizeDialog({ store, panelId, onClose }: { store: EditorStore; panelId: ID; onClose: () => void }) {
  const { project, sceneId } = useEditor(store, (s) => s);
  const panel = project.panels[panelId];
  const page = pageFor(project, project.scenes[sceneId]?.chapterId, panelId);
  const slot = page?.layout.pages[page.page].slots.find((s) => s.panelId === panelId);
  const [height, setHeight] = useState(String(panel?.height ?? PANEL_HEIGHT_MIN));
  const [frameW, setFrameW] = useState(String(slot?.w ?? ''));
  const [frameH, setFrameH] = useState(String(slot?.h ?? ''));
  const form = useId();
  const changed = panel && (Number(height) !== panel.height || (slot && (Number(frameW) !== slot.w || Number(frameH) !== slot.h)));
  function apply() {
    if (!panel || !changed) return;
    const commands: Command[] = [];
    if (Number(height) !== panel.height) commands.push({ type: 'setPanel', panelId, patch: { height: Number(height) } });
    if (page && slot && (Number(frameW) !== slot.w || Number(frameH) !== slot.h)) {
      const layout = page.layout;
      const pages = layout.pages.map((pg, index) =>
        index !== page.page ? pg : { ...pg, slots: pg.slots.map((s) => (s.id === slot.id ? { ...s, w: Number(frameW), h: Number(frameH) } : s)) },
      );
      commands.push({ type: 'upsertPrintLayout', layout: { ...layout, pages } });
    }
    if (store.dispatch({ type: 'batch', label: 'Resize panel', commands }).ok) onClose();
  }
  return (
    <Modal
      title="Panel size"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" form={form} type="submit" disabled={!changed}>
            Apply size
          </button>
        </>
      }
    >
      <form
        id={form}
        className="stack panel-size-form"
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
      >
        <Dimension label="Canvas height" value={height} onChange={setHeight} min={PANEL_HEIGHT_MIN} max={PANEL_HEIGHT_MAX} increment={50} integer />
        <p className="small muted">
          The drawing canvas is {PANEL_WIDTH} units wide. Adjust its height from {PANEL_HEIGHT_MIN} to {PANEL_HEIGHT_MAX} units.
        </p>
        {page && slot && (
          <fieldset className="stack">
            <legend>Frame on page {page.page + 1}</legend>
            <Dimension
              label="Frame width (mm)"
              value={frameW}
              onChange={setFrameW}
              min={0.01}
              max={Math.max(slot.w, page.layout.template.pageW + 2 * page.layout.template.bleed)}
              increment={1}
            />
            <Dimension
              label="Frame height (mm)"
              value={frameH}
              onChange={setFrameH}
              min={0.01}
              max={Math.max(slot.h, page.layout.template.pageH + 2 * page.layout.template.bleed)}
              increment={1}
            />
          </fieldset>
        )}
      </form>
    </Modal>
  );
}
