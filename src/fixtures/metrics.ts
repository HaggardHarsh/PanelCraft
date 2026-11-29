import type { TextMetrics } from '../render/plan';

/** Deterministic metrics used to generate the legacy layout oracle (fixtures/*.layout.json). */
export const FIXTURE_METRICS: TextMetrics = { measure: (t, size) => t.length * size * 0.5 };
