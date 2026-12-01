import { Modal } from './common';

export function AboutContent() {
  return (
    <div className="stack">
      <p>
        In 1996 Microsoft Research released <strong>Comic Chat</strong>. As people typed in a chat room, it staged their characters in comic panels, picked poses and expressions and laid out the balloons, turning a conversation into a comic instantly.{' '}
        <a href="https://github.com/microsoft/comic-chat" target="_blank" rel="noreferrer">
          Microsoft's Comic Chat history
        </a>
      </p>
      <p>
        <strong>PanelCraft Studio</strong> brings that interaction back for working creators. Paste or type dialogue and your saved cast appears in panels with editable balloons. Then keep going: paint, letter, direct the camera, track continuity across chapters, and publish webtoon strips, print pages, PDF and layered PSD.
      </p>
      <p>
        The <strong>Character Library</strong> is the heart of it. Draw a character once, save the original art and layers, and summon them in any chapter. Ask for a new pose or a changed feature and you get a draft built from <em>your</em> references. You review it, paint over it, and decide whether it is used once, saved to the library, or rolled out to selected panels. Nothing changes your comic without your approval.
      </p>
      <p className="faint small">
        Projects and libraries live in this browser. Choose “Download project” in the editor to save a portable backup. Drawing works offline. AI requests go to the studio’s server when you send them.
      </p>
      <p className="small muted">
        PanelCraft includes original artwork and pieces from credited artists. Each catalog entry lists its creator, source, and license.{' '}
        <a href="/art/CREDITS.txt" target="_blank" rel="noreferrer">Homepage artwork credits</a>
      </p>
      <p className="small muted">
        Comic Neue, Bangers, and Patrick Hand use the SIL Open Font License.{' '}
        <a href="/licenses/" target="_blank" rel="noreferrer">
          Font licenses
        </a>
      </p>
    </div>
  );
}

export function AboutDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="About PanelCraft Studio" onClose={onClose} footer={<button className="btn" onClick={onClose}>Close</button>}>
      <AboutContent />
    </Modal>
  );
}
