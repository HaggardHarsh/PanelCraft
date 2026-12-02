import type { EditorStore } from '../app/store';
import type { BlendMode, ID, Layer } from '../domain/types';
import { Slider } from './common';

const groups: { name: string; modes: BlendMode[] }[] = [
  { name: 'Darken', modes: ['darken', 'multiply', 'color-burn'] },
  { name: 'Lighten', modes: ['lighten', 'screen', 'color-dodge'] },
  { name: 'Contrast', modes: ['overlay', 'soft-light', 'hard-light'] },
  { name: 'Difference', modes: ['difference', 'exclusion'] },
  { name: 'Color', modes: ['hue', 'saturation', 'color', 'luminosity'] },
];

export function LayerBlendControls({ store, panelId, layer }: { store: EditorStore; panelId: ID; layer: Layer }) {
  return (
    <div className="layer-blending">
      <label className="field">
        <span>Blend</span>
        <select
          aria-label="Blend"
          value={layer.blend}
          onChange={(e) =>
            store.dispatch({
              type: 'updateLayer',
              panelId,
              layerId: layer.id,
              patch: { blend: e.target.value as BlendMode },
            })
          }
        >
          <option value="normal">Normal</option>
          {groups.map((group) => (
            <optgroup key={group.name} label={group.name}>
              {group.modes.map((mode) => (
                <option key={mode} value={mode}>
                  {mode[0].toUpperCase() + mode.slice(1).replace('-', ' ')}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <Slider
        label="Opacity"
        numericLabel="Layer opacity (%)"
        min={0}
        max={100}
        value={Math.round(layer.opacity * 100)}
        onChange={(value) =>
          store.dispatch(
            { type: 'updateLayer', panelId, layerId: layer.id, patch: { opacity: value / 100 } },
            { groupKey: 'opacity:' + layer.id },
          )
        }
      />
    </div>
  );
}
