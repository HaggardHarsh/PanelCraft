import { useRef, useState } from 'react';
import { ChevronRight, Search } from 'lucide-react';
import { Modal } from './common';

const stopWords = new Set([
  'a',
  'an',
  'the',
  'i',
  'my',
  'to',
  'how',
  'do',
  'does',
  'is',
  'it',
  'can',
  'cannot',
  "can't",
  'can’t',
  'why',
  'on',
  'in',
  'of',
  'what',
]);
const guides = [
  {
    group: 'Writing and panels',
    title: 'Turn a novel excerpt into panels',
    terms: 'ai prose paragraph storyboard speaker manhwa draft',
    body: 'Open Insert → Adapt a novel excerpt. Paste your passage and choose Adapt excerpt. Compare each proposed panel with its highlighted source, assign speakers, then choose Create panels. Save and close keeps the review in this browser. Reopen it from Insert in the same scene.',
  },
  {
    group: 'Writing and panels',
    title: 'A line has the wrong speaker or wording',
    terms: 'dialogue balloon text narration silent cast',
    body: 'In storyboard review, edit the Speaker and Dialogue fields before creating panels. Give each spoken line a speaker or remove the line for a silent panel. After staging, open Write to edit a script line. Its balloon updates from the same text.',
  },
  {
    group: 'Writing and panels',
    title: 'Add, resize, or delete a panel',
    terms: 'remove frame dimensions height width gap canvas delete key',
    body: 'In Write, choose Add panel at end. To resize it, select its thumbnail and open Panel size. To remove it, focus the panel thumbnail and press Delete, then confirm. When a layer or text field has focus, Delete acts on that selection. Undo restores a deleted panel.',
  },
  {
    group: 'Artwork and layers',
    title: 'Add two images to the same panel',
    terms: 'upload import multiple stack layers pictures',
    body: 'Choose a panel in Draw. In Layers, choose Add image layer and select your files. Each image gets its own layer. Select a layer to position or resize that image independently. On a small screen, open Layers above the canvas.',
  },
  {
    group: 'Artwork and layers',
    title: 'An image upload was rejected',
    terms: 'file size too large import unsupported invalid png jpeg jpg webp svg dimensions',
    body: 'Use a PNG, JPEG or WebP file up to 8 MiB and 4,096 pixels per side. Resize an oversized image or export it in a supported format, then choose Add image layer again. If the file cannot be decoded, open the original in an image editor and export a fresh copy.',
  },
  {
    group: 'Artwork and layers',
    title: 'A background appears in every panel',
    terms: 'backdrop scene setting scope replace change all panels',
    body: 'A scene backdrop supplies the background for panels that inherit it. Select the panel in Draw, open Library, choose a background and set its destination to the current panel. This overrides the scene backdrop for that panel.',
  },
  {
    group: 'Artwork and layers',
    title: 'Move, resize, or crop artwork',
    terms: 'character smaller larger scale drag handles background image cut off',
    body: 'Select the Move tool in Draw and select the character, image, or Background layer. Drag the artwork to move it or drag a corner handle to resize it. For a character, choose Crop → Custom crop. For an image or backdrop, choose Crop artwork. Drag the crop edges and apply.',
  },
  {
    group: 'Artwork and layers',
    title: 'A pose or expression is unavailable',
    terms: 'face facial body direction flip facing variant greyed out',
    body: 'Select the character in Draw and check its pose, expression and outfit in Properties. Available combinations depend on the artwork saved for that character. Use Flip left/right to change facing. Direct panel lets you import art or choose a character kit with more expressions.',
  },
  {
    group: 'Artwork and layers',
    title: 'Warp a silhouette or smudge a color edge',
    terms: 'liquify distort push drag blend mix brush drawing paint precision strength size',
    body: 'Select a visible, unlocked paint layer in Draw. Choose Warp push (R) to bend the pixels under the brush, or Smudge (S) to mix neighboring colors. Enter the size and strength above the canvas. A marquee or lasso limits the edit, and Lock transparency preserves the silhouette. Undo reverses one drag.',
  },
  {
    group: 'Artwork and layers',
    title: 'Blend or retouch a copy of your layers',
    terms: 'stamp visible merge composite rasterize opacity multiply screen overlay percentage',
    body: 'To combine the visible artwork on a new top paint layer, choose Stamp visible in Layers. For a single imported image, choose Rasterize and hide the original while you edit the copy. In Layers, choose a Blend mode or enter a layer opacity percentage. Multiply is useful for shadows and Screen for highlights.',
  },
  {
    group: 'Workspace and AI',
    title: 'A sidebar is hidden or too narrow',
    terms: 'sections clipped cut off layout split divider tools properties cast focus canvas',
    body: 'On desktop, drag the divider between sections or focus it and use the arrow keys. Double-click the divider to reset it. Toggle Focus canvas to bring the docks back. On smaller screens, use the workspace panel buttons above the canvas to open the drawer you need.',
  },
  {
    group: 'Workspace and AI',
    title: 'An AI button is disabled or a request failed',
    terms: 'generate generation api key quota credits offline model novel image variation',
    body: 'Check the status shown in the AI dialog. Text adaptation, image generation and character variation depend on separately enabled server capabilities. If the service reports a quota limit, wait for the reset. If it reports a connection problem, reconnect and check the request status before submitting again. Drawing, importing and catalog artwork are available independently.',
  },
  {
    group: 'Workspace and AI',
    title: 'An outfit or prop triggers a continuity warning',
    terms: 'issues conflict story event clothes holder mismatch',
    body: 'Open the continuity report to see the scene, panel, expected value and actual value. Choose Resolve for that warning. If the change belongs in the story, record a story event. Otherwise adjust the panel to match.',
  },
  {
    group: 'Saving and publishing',
    title: 'Find a missing project or restore a backup',
    terms: 'lost old previous projects storage device browser local import archive',
    body: 'On the home page, choose Continue with your projects in the browser profile where you created the comic. To move it to another browser, use File → Download project (.panelcraft) and import that file from the home page.',
  },
  {
    group: 'Saving and publishing',
    title: 'Autosave failed or another tab has newer edits',
    terms: 'save error conflict quota full storage deleted recover unsaved backup',
    body: 'Keep the editor open. If saving failed, choose Download backup now before freeing browser storage, then choose Retry. For a conflict between tabs, Save mine as a copy keeps your edits. Reopen saved version loads the version from the other tab.',
  },
  {
    group: 'Saving and publishing',
    title: 'Export a scrolling episode or print pages',
    terms: 'publish webtoon manhwa manga png jpeg strips pdf resolution preflight psd',
    body: 'Open Publish. Choose Webtoon strips to preview the cuts and export a scrolling episode. For a printed comic, choose Print pages & PDF, check the page layout and review any preflight warnings. For layered Photoshop files, choose Export PSD in Publish. Select a panel to download, or export pages from a print layout.',
  },
];

interface Props {
  issueCount: number;
  saveProblem: string | null;
  onContinuity: () => void;
  onClose: () => void;
}

export function EditorHelp({ issueCount, saveProblem, onContinuity, onClose }: Props) {
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const words = (query.toLowerCase().match(/[a-z0-9’']+/g) ?? []).filter((word) => !stopWords.has(word));
  const matches = guides.filter((g) => {
    const text = [g.group, g.title, g.terms, g.body].join(' ').toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const groups = [...new Set(matches.map((g) => g.group))];
  return (
    <Modal title="Editor help" onClose={onClose}>
      <div className="editor-guide">
        <label className="guide-search">
          <Search size={17} aria-hidden="true" />
          <input
            ref={search}
            type="search"
            aria-label="Search editor help"
            placeholder="Search editor help…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        {!words.length && (
          <section className="guide-project">
            <h3>This project</h3>
            {saveProblem && <p>{saveProblem}</p>}
            <button className="link" onClick={onContinuity}>
              {issueCount ? `Review ${issueCount} continuity warning${issueCount === 1 ? '' : 's'}` : 'Open continuity report'}{' '}
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          </section>
        )}
        <span className="sr-only" role="status">
          {matches.length} help topics
        </span>
        {groups.map((group) => (
          <section key={group}>
            <h3>{group}</h3>
            {matches
              .filter((g) => g.group === group)
              .map((g) => (
                <details key={g.title}>
                  <summary>
                    <ChevronRight size={15} aria-hidden="true" />
                    {g.title}
                  </summary>
                  <p>{g.body}</p>
                </details>
              ))}
          </section>
        ))}
        {!matches.length && (
          <div className="guide-empty">
            <p>No topics match “{query}”. Try “crop”, “layers” or “saving”.</p>
            <button
              className="btn sm"
              onClick={() => {
                search.current?.focus();
                setQuery('');
              }}
            >
              Clear search
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}
