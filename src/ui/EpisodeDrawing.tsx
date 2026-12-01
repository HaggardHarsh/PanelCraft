import { useEditor, type EditorStore } from '../app/store';
import { chapterPanels } from '../domain/resolve';
import type { RenderService } from '../render/service';
import { PanelThumb } from './common';
import { Viewport } from './Viewport';
export function EpisodeDrawing({ store, renderer }: { store: EditorStore; renderer: RenderService }) {
  const { project, panelId, sceneId } = useEditor(store, (s) => s);
  const panels = chapterPanels(project, project.scenes[sceneId].chapterId);
  return (
    <div className="scroll-drawing" aria-label="Edit vertical episode">
      {panels.map((p, i) => (
        <div key={p.id} style={{ aspectRatio: '800/' + p.height, marginBottom: (p.gap / 800) * 100 + '%' }}>
          {p.id === panelId ? (
            <Viewport store={store} renderer={renderer} embedded />
          ) : (
            <button aria-label={'Edit panel ' + (i + 1)} onClick={() => store.selectPanel(p.id)}>
              <PanelThumb project={project} panelId={p.id} renderer={renderer} width={450} alt="" />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
