import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/comic-neue/400.css';
import '@fontsource/comic-neue/700.css';
import '@fontsource/comic-neue/400-italic.css';
import '@fontsource/comic-neue/700-italic.css';
import '@fontsource/bangers/400.css';
import '@fontsource/patrick-hand/400.css';
import comic400 from '@fontsource/comic-neue/files/comic-neue-latin-400-normal.woff2?url';
import comic700 from '@fontsource/comic-neue/files/comic-neue-latin-700-normal.woff2?url';
import comic400i from '@fontsource/comic-neue/files/comic-neue-latin-400-italic.woff2?url';
import comic700i from '@fontsource/comic-neue/files/comic-neue-latin-700-italic.woff2?url';
import bangers from '@fontsource/bangers/files/bangers-latin-400-normal.woff2?url';
import patrick from '@fontsource/patrick-hand/files/patrick-hand-latin-400-normal.woff2?url';
import './ui/styles.css';
import './ui/studio-design.css';
import './ui/home.css';
import './ui/editor-layout.css';
import { App } from './app/App';
import { registerWorkerFont } from './render/service';

// The render worker loads the same bundled fonts so worker and main-thread lettering are identical.
const abs = (u: string) => new URL(u, location.href).href;
registerWorkerFont('Comic Neue', '400', 'normal', abs(comic400));
registerWorkerFont('Comic Neue', '700', 'normal', abs(comic700));
registerWorkerFont('Comic Neue', '400', 'italic', abs(comic400i));
registerWorkerFont('Comic Neue', '700', 'italic', abs(comic700i));
registerWorkerFont('Bangers', '400', 'normal', abs(bangers));
registerWorkerFont('Patrick Hand', '400', 'normal', abs(patrick));

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
