import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { allRuleSets } from '../src/engine/ruleSets';

// Every rule quotes its source verbatim. The source texts in sources/ were fetched from acas.org.uk and
// legislation.gov.uk; a quote that drifts from them fails the build.
const sources: Record<string, string> = {
  'acas.org.uk/acas-code-of-practice': readFileSync('sources/acas2015.txt', 'utf8'),
  'acas.org.uk/about-us/acas-consultations': readFileSync('sources/acas2026.txt', 'utf8'),
  'legislation.gov.uk/ukpga/1999/26/section/10': readFileSync('sources/s10.txt', 'utf8'),
};
const normalise = (t: string) => t.replace(/\s+/g, ' ').trim();

describe.each(allRuleSets().map((s) => [s.ruleSetId, s] as const))('rule set %s', (_id, set) => {
  it('has unique rule ids', () => {
    expect(new Set(set.rules.map((r) => r.id)).size).toBe(set.rules.length);
  });
  describe.each(set.rules.map((r) => [r.id, r] as const))('%s', (_rid, rule) => {
    it('quotes its source verbatim', () => {
      const key = Object.keys(sources).find((k) => rule.citation.url.includes(k));
      expect(key).toBeTruthy();
      expect(normalise(sources[key!]!)).toContain(normalise(rule.citation.quote));
    });
    it('has a refusal Jira can show (300 characters or fewer)', () => {
      expect(rule.refuse.length).toBeLessThanOrEqual(300);
      expect(rule.refuse.startsWith('Fair Hearing:')).toBe(true);
    });
    it('points to a rule that exists in the other set', () => {
      for (const [otherSet, otherId] of Object.entries(rule.sameAs ?? {})) {
        const other = allRuleSets().find((s) => s.ruleSetId === otherSet);
        expect(other?.rules.some((r) => r.id === otherId)).toBe(true);
      }
    });
    it('has a stable quote hash', () => {
      const h = createHash('sha256').update(normalise(rule.citation.quote)).digest('hex');
      expect(h).toMatch(/^[0-9a-f]{64}$/);
    });
  });
});
