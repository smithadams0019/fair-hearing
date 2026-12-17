import { describe, expect, it, vi } from 'vitest';
vi.mock('@forge/api', () => ({ default: { asApp: vi.fn(), asUser: vi.fn() }, route: (s: TemplateStringsArray, ...v: unknown[]) => s.reduce((a, x, i) => a + x + (i < v.length ? String(v[i]) : ''), '') }));
const { appealCutoff, beforeCutoff } = await import('../src/resolvers/involvement');
import { cleanDismissal, ev, withEvents } from './caseBuilder';
import type { Involvement } from '../src/engine/independence';

const seen = (on: string | null): Involvement => ({ source: 'jira', what: 'commented', on, weight: 'fail' });

describe('which Jira activity counts against an appeal manager', () => {
  it('starts the appeal stage when the appeal is lodged', () => {
    expect(appealCutoff(withEvents(cleanDismissal(), ev('appeal_lodged', '2026-11-27')))).toBe('2026-11-27');
  });
  it('falls back to the decision when no appeal is lodged yet', () => {
    expect(appealCutoff(cleanDismissal())).toBe('2026-11-23');
  });
  it('has no cut-off before any decision', () => {
    expect(appealCutoff({ ...cleanDismissal(), events: [] })).toBeNull();
  });
  it('keeps earlier and undated involvement and drops the appeal itself', () => {
    const found = [seen('2026-11-10'), seen(null), seen('2026-11-27'), seen('2026-12-01')];
    expect(beforeCutoff(found, '2026-11-27').map((x) => x.on)).toEqual(['2026-11-10', null]);
    expect(beforeCutoff(found, null)).toHaveLength(4);
  });
});
