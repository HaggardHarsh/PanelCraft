// Wire contract shared by the browser client and the same-origin AI service (server/).

export type AiKind = 'text' | 'image';

export interface StoryPanel {
  source: string;
  setting: string;
  direction: string;
  framing: 'wide' | 'medium' | 'close';
  cast: string[];
  dialogue: { speaker: string; text: string }[];
  caption: string;
}

export type CapabilityId = 'novel.adapt' | 'script.suggest' | 'image.generate' | 'image.edit' | 'character.variation';

export interface CapabilityStatus {
  /** True only when the deployment's smoke test (for characters, the evaluation set, plus approval if required) passed. */
  available: boolean;
  note: string;
  /** How a separate pose guide reaches the model. */
  poseGuidance?: 'native' | 'reference-image' | 'unavailable';
  mask?: boolean;
  transparent?: boolean;
  multiInput?: boolean;
}

export interface CapabilityReport {
  enabled: boolean;
  reason?: string;
  provider: { text: string; image: string };
  capabilities: Record<CapabilityId, CapabilityStatus>;
  quota: { text: { used: number; limit: number }; image: { used: number; limit: number }; resetsAt: string } | null;
  limits: { maxRequestBytes: number; maxImages: number; jobTtlHours: number };
}

export interface LabelledImage {
  label: string;
  /** data:image/png;base64,… */
  dataUrl: string;
}

export type JobRequest =
  | { operation: 'novel.adapt'; excerpt: string; cast: string[] }
  | { operation: 'script.suggest'; instruction: string; excerpt: string }
  | { operation: 'image.generate'; prompt: string; size: string; background: 'transparent' | 'opaque'; candidates?: number }
  | { operation: 'image.edit'; prompt: string; image: LabelledImage; mask: LabelledImage | null; background: 'transparent' | 'opaque'; candidates?: number }
  | { operation: 'character.variation'; prompt: string; references: LabelledImage[]; poseGuide: LabelledImage | null; source: LabelledImage | null; mask: LabelledImage | null; background: 'transparent' | 'opaque'; candidates?: number };
/** Image requests ask for this many alternatives by default; the author picks one. */
export const IMAGE_CANDIDATES = 3;

export const OPERATION_KIND: Record<JobRequest['operation'], AiKind> = {
  'novel.adapt': 'text',
  'script.suggest': 'text',
  'image.generate': 'image',
  'image.edit': 'image',
  'character.variation': 'image',
};

export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'expired';

export interface JobView {
  id: string;
  operation: JobRequest['operation'];
  status: JobStatus;
  createdAt: string;
  expiresAt: string;
  error: string | null;
  /** Set when status is succeeded. Image results are fetched from /result. */
  result: { kind: 'storyboard'; panels: StoryPanel[]; model: string } | { kind: 'image'; mime: string; width: number; height: number; model: string; capabilityNote?: string; /** Alternatives returned (fetch each with result(id, index)). */ count?: number } | { kind: 'text'; suggestions: ScriptSuggestion[]; model: string } | null;
  /** True when a failure happened after the provider may have billed; the job is never retried automatically. */
  ambiguous?: boolean;
}

/** A proposed script edit. References beats by their 1-based position in the excerpt the author approved for sending. */
export interface ScriptSuggestion {
  beat: number;
  change: 'dialogue' | 'split' | 'framing' | 'expression' | 'spacing';
  /** For dialogue: line number within the beat (1-based). */
  line?: number;
  value: string;
  explanation: string;
}

/** The exact preamble the service prepends to script requests (shown to the author before sending). */
export const SCRIPT_SYSTEM_PROMPT = `You are a comic script editor. You receive an excerpt of a comic script: beats numbered "Beat N", each line "Speaker: text", "[direction]", "CAPTION: text" or "SFX: text". Suggest at most 8 concrete edits that improve pacing and readability. Reply with JSON only: {"suggestions":[{"beat":N,"change":"dialogue"|"split"|"framing"|"expression"|"spacing","line":M,"value":"...","explanation":"..."}]}. For "dialogue", value is the replacement line text. For "split", value is the line number after which to start a new panel. For "framing", value is wide, medium or close. For "expression", value is "Name: expression". For "spacing", value is a gap in pixels between 24 and 160. Line numbers start at 1 within the beat; omit "line" for framing and spacing. Do not invent characters.`;

export const IMAGE_STYLE_SUFFIX = 'Flat 2D comic illustration on a fully transparent background, clean ink lines, no text, no panel border.';
