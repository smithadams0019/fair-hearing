import { loadReplays, playReplay } from '../eval/replayCheck';
import { getRuleSet } from '../src/engine/ruleSets';

const replays = loadReplays();
const nameLeft = /\b(?:Mr|Mrs|Ms|Miss|Mx|Dr|Prof|Sir|Dame)\.?\s+[A-Z][a-z]/;

describe('casebook replays', () => {
  it('exist', () => {
    expect(replays.length).toBeGreaterThan(0);
  });

  for (const r of replays) {
    describe(r.id, () => {
      it('cite a GOV.UK decision, a case number and the tribunal’s own sentences', () => {
        expect(r.url).toMatch(/^https:\/\/www\.gov\.uk\/employment-tribunal-decisions\//);
        expect(r.caseNo).toMatch(/^\d{6,7}\/\d{4}$/);
        expect(r.findingSentence.length).toBeGreaterThan(20);
        if (r.upliftPct !== null) expect(r.upliftSentence).toMatch(new RegExp(`${r.upliftPct}\\s*(?:%|per\\s*cent)`, 'i'));
      });

      it('name nobody and quote every event', () => {
        for (const s of [r.findingSentence, r.upliftSentence ?? '', ...r.facts.events.map((e) => e.quote ?? '')]) expect(nameLeft.test(s), s).toBe(false);
        for (const e of r.facts.events) expect((e.quote ?? '').length).toBeGreaterThan(10);
        const ids = new Set(r.facts.parties.map((p) => p.id));
        for (const e of r.facts.events) if (e.by) expect(ids.has(e.by)).toBe(true);
      });

      it('expect a refusing rule from the rule set', () => {
        const rule = getRuleSet(r.facts.ruleSetId).rules.find((x) => x.id === r.expected.ruleId);
        expect(rule?.severity).toBe('refuse');
      });

      it('refuse on the expected date and not before', () => {
        const played = playReplay(r);
        expect(played.quietBefore).toBe(true);
        expect(played.firstRefusalOn).toBe(r.expected.refuseOn);
      });
    });
  }
});
