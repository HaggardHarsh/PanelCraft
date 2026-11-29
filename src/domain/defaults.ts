import type { BubbleKind, LetterStyle, PrintTemplate } from './types';

export const FONTS = {
  lettering: 'Comic Neue',
  display: 'Bangers',
  hand: 'Patrick Hand',
} as const;

export const BUILTIN_STYLES: Record<string, LetterStyle> = {
  style_speech: { id: 'style_speech', name: 'Speech', font: FONTS.lettering, size: 24, weight: 700, italic: false, uppercase: false, color: '#1d1a24', fill: '#ffffff', outline: '#1d1a24' },
  style_thought: { id: 'style_thought', name: 'Thought', font: FONTS.lettering, size: 22, weight: 700, italic: true, uppercase: false, color: '#1d1a24', fill: '#ffffff', outline: '#1d1a24' },
  style_whisper: { id: 'style_whisper', name: 'Whisper', font: FONTS.lettering, size: 20, weight: 400, italic: true, uppercase: false, color: '#4a4552', fill: '#ffffff', outline: '#6b6573' },
  style_shout: { id: 'style_shout', name: 'Shout', font: FONTS.display, size: 30, weight: 400, italic: false, uppercase: true, color: '#1d1a24', fill: '#ffffff', outline: '#1d1a24' },
  style_caption: { id: 'style_caption', name: 'Caption', font: FONTS.hand, size: 22, weight: 400, italic: false, uppercase: false, color: '#1d1a24', fill: '#fff3c4', outline: '#1d1a24' },
  style_sfx: { id: 'style_sfx', name: 'Sound effect', font: FONTS.display, size: 56, weight: 400, italic: false, uppercase: true, color: '#d6402c', fill: '#ffffff', outline: '#1d1a24' },
};

export const DEFAULT_STYLE_FOR: Record<BubbleKind, string> = {
  speech: 'style_speech',
  thought: 'style_thought',
  whisper: 'style_whisper',
  shout: 'style_shout',
  caption: 'style_caption',
  sfx: 'style_sfx',
};

export const PRINT_TEMPLATES: Record<string, { label: string; template: PrintTemplate; rows: number[] }> = {
  'us-comic': { label: 'US comic (6.625 × 10.25 in)', template: { pageW: 168.3, pageH: 260.4, margin: 12, gutter: 4, bleed: 3.175, ppi: 300, cropMarks: true }, rows: [1, 2, 2] },
  a4: { label: 'A4 (210 × 297 mm)', template: { pageW: 210, pageH: 297, margin: 14, gutter: 5, bleed: 3, ppi: 300, cropMarks: true }, rows: [2, 1, 2] },
  b5: { label: 'B5 manga (182 × 257 mm)', template: { pageW: 182, pageH: 257, margin: 12, gutter: 4, bleed: 3, ppi: 300, cropMarks: true }, rows: [1, 2, 1] },
  letter: { label: 'US Letter (8.5 × 11 in)', template: { pageW: 215.9, pageH: 279.4, margin: 14, gutter: 5, bleed: 3.175, ppi: 300, cropMarks: true }, rows: [2, 2] },
};
