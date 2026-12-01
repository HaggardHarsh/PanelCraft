import { describe, expect, it } from 'vitest';
import { createBlankProject } from '../assets/blank';
import { executeCommand } from '../domain/commands';
import { validateProject } from '../domain/schema';
import type { AssetLicense } from '../domain/types';
import { creditsText, projectCredits } from './client';

const lic = (license: AssetLicense['license'], sourceId: string): AssetLicense => ({ catalogEntryId: sourceId, catalogVersion: 't', sourceId, title: sourceId, creator: 'Someone', creatorUrl: null, sourceUrl: 'https://example.org', license, licenseUrl: 'https://creativecommons.org/', attributionText: license === 'CC0-1.0' ? null : `${sourceId} credit`, modifications: 'Trimmed.' });

describe('credits', () => {
  it('marks ShareAlike art and keeps CC0 art credited but not required', () => {
    let p = createBlankProject();
    for (const [i, l] of [['a', 'CC-BY-SA-4.0'], ['b', 'CC0-1.0']] as const) {
      const r = executeCommand(p, { type: 'registerAsset', meta: { hash: i.repeat(64), role: 'figure', mime: 'image/png', width: 10, height: 10, name: i, provenance: 'x', anchors: {}, license: lic(l, `src-${i}`) } });
      if (r.ok) p = r.project;
    }
    expect(validateProject(p).ok).toBe(true);
    const c = projectCredits(p);
    expect(c.map((x) => [x.sourceId, x.attributionRequired, x.shareAlike])).toEqual([
      ['src-a', true, true],
      ['src-b', false, false],
    ]);
    const text = creditsText('T', c);
    expect(text).toContain('src-a credit');
    expect(text).toContain('ShareAlike: works that adapt this art must be shared under CC BY-SA 4.0');
  });
});
