import { ArrowUpRight, PenLine } from 'lucide-react';
import waveSmall from '../assets/previews/breaking-wave-480.webp';
import waveMedium from '../assets/previews/breaking-wave-828.webp';

export function StudioIntro({ onStart }: { onStart: () => void }) {
  return (
    <section className="studio-intro" aria-labelledby="studio-name">
      <div className="intro-type">
        <h1 id="studio-name">
          PanelCraft <em>Studio</em>
        </h1>
        <p>
          Turn a line of dialogue into a page of comics.
          <br />
          Draw your cast, letter each panel, and publish in print or as a vertical scroll.
        </p>
        <button className="btn primary intro-start" onClick={onStart}>
          <PenLine size={18} /> Start creating
        </button>
      </div>
      <figure className="intro-print">
        <img
          src="/art/breaking-wave.webp"
          srcSet={`${waveSmall} 480w, ${waveMedium} 828w, /art/breaking-wave.webp 1400w`}
          sizes="(max-width: 680px) 100vw, 49vw"
          width={1400}
          height={803}
          fetchPriority="high"
          alt="A breaking wave drawn in curling lines of blue ink"
        />
        <figcaption>
          <a href="/art/CREDITS.txt" target="_blank" rel="noreferrer">
            <span>Katsushika Hokusai · The Met</span>
          </a>
        </figcaption>
      </figure>
    </section>
  );
}

export function AiHighlight() {
  return (
    <section className="ai-highlight" aria-labelledby="ai-title">
      <h2 id="ai-title">
        <em>AI</em> in the studio
      </h2>
      <div className="pose-proof">
        <figure>
          <img src="/art/anna-reference.webp" width={300} height={600} loading="lazy" alt="Anna, a cast reference drawn by Cabbit" />
          <figcaption>Anna · Cabbit</figcaption>
        </figure>
        <div>
          <small>Example pose request</small>
          <blockquote>“Turn her head toward the open door.”</blockquote>
        </div>
      </div>
      <p>Ask for a new pose from your character references, or get dialogue suggestions for a scene. Review each draft before it enters your comic.</p>
      <details>
        <summary>How AI drafts work</summary>
        <p>
          In the editor, select a character reference for a pose draft or open script suggestions in Write. These tools are available when the studio’s AI
          service is connected.
        </p>
      </details>
    </section>
  );
}

export function StudioFeatures() {
  return (
    <section id="features" className="studio-features" aria-labelledby="features-title">
      <h2 id="features-title">Inside the studio</h2>
      <dl>
        <div>
          <dt>Script to panels</dt>
          <dd>Paste a conversation. Speakers from your cast appear in panels with balloons you can move and rewrite.</dd>
        </div>
        <div>
          <dt>Layered drawing</dt>
          <dd>Ink across a page or zoom into one frame. Keep pencils, color, and lettering on separate layers.</dd>
        </div>
        <div>
          <dt>Print &amp; scroll</dt>
          <dd>Lay out print pages, preview a chapter on a phone, and export a PDF, layered PSD, or webtoon strips.</dd>
        </div>
      </dl>
    </section>
  );
}

export function HomeFooter({ onAbout }: { onAbout: () => void }) {
  return (
    <footer className="studio-footer" id="about">
      <section>
        <h2>About us</h2>
        <p>
          Microsoft’s Comic Chat turned conversations into comics. PanelCraft Studio builds on that idea with tools to redraw every panel and bring the same
          cast back for another chapter.
        </p>
        <button onClick={onAbout}>
          About the studio <ArrowUpRight size={15} />
        </button>
      </section>
      <section>
        <h2>Contact</h2>
        <p>Have a question, a bug to report, or an idea for the studio?</p>
        <a href="mailto:harshit989111@gmail.com">
          harshit989111@gmail.com <ArrowUpRight size={15} />
        </a>
      </section>
    </footer>
  );
}
