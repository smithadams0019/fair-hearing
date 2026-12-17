import { readExtractions, readGold, quoteIn } from '../eval/runEval';
import { getRuleSet } from '../src/engine/ruleSets';

const gold = readGold();
const extractions = readExtractions();
const ruleIds = new Set(getRuleSet('UK-ACAS-DG-2015').rules.map((r) => r.id));
const nameLeft = /\b(?:Mr|Mrs|Ms|Miss|Mx|Dr|Prof|Sir|Dame)\.?\s+[A-Z][a-z]/;

describe('gold labels', () => {
  it('exist', () => {
    expect(gold.length).toBeGreaterThan(0);
  });
  it('use only 2015 Code rule ids', () => {
    for (const g of gold) for (const r of [...g.codeBreachesFound, ...g.breachesRejected]) expect(ruleIds.has(r)).toBe(true);
  });
  it('carry a verified quote for every label, and every quote is ok', () => {
    for (const g of gold) {
      for (const r of g.codeBreachesFound) expect(g.quotes.some((q) => q.about === r && q.verdict === 'found' && q.ok)).toBe(true);
      for (const r of g.breachesRejected) expect(g.quotes.some((q) => q.about === r && q.verdict === 'rejected' && q.ok)).toBe(true);
      if (g.upliftApplied) {
        expect(g.upliftPct).not.toBeNull();
        expect(g.quotes.some((q) => q.about === 'uplift' && q.ok)).toBe(true);
      }
      for (const q of g.quotes) {
        expect(q.ok).toBe(true);
        expect(q.text.length).toBeGreaterThan(10);
      }
    }
  });
  it('quote the uplift percentage the label states', () => {
    for (const g of gold.filter((x) => x.upliftApplied)) {
      const q = g.quotes.find((x) => x.about === 'uplift');
      expect(q?.text).toMatch(new RegExp(`(?<!\\d)${String(g.upliftPct).replace('.0', '')}(?:\\.0+)?\\s*(?:%|per\\s*cent|percent)`, 'i'));
    }
  });
  it('hold no honorific followed by a name', () => {
    for (const g of gold) for (const q of g.quotes) expect(nameLeft.test(q.text), q.text).toBe(false);
  });
});

describe('extractions', () => {
  it('give every event a quote with no name left, and point `by` at a listed party', () => {
    for (const x of extractions.values()) {
      for (const run of [x.masked, x.unmasked]) {
        for (const facts of [run.facts, run.grievanceFacts]) {
          if (!facts) continue;
          const ids = new Set(facts.parties.map((p) => p.id));
          for (const e of facts.events) {
            expect(e.source).toBe('replay');
            expect(e.quote && e.quote.length > 10).toBe(true);
            expect(nameLeft.test(e.quote ?? ''), e.quote).toBe(false);
            if (e.by) expect(ids.has(e.by)).toBe(true);
            if (e.on) expect(e.on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
            if (e.on) expect(e.on <= x.decisionDate).toBe(true);
          }
        }
      }
    }
  });
  it('take masked quotes from the masked text: none holds List E judging language', () => {
    const listE = /\bshould\s+have\b|\bought\s+to\b|\bunreasonabl\w*|\bunfair\w*|\bAcas\s+Code\b|\b207A\b|\buplift\w*|\bimpartial\w*/i;
    for (const x of extractions.values()) for (const e of x.masked.facts.events) expect(listE.test(e.quote ?? ''), e.quote).toBe(false);
  });
  it('quoteIn agrees with the pipeline rule', () => {
    expect(quoteIn('a  b', 'x a b y')).toBe(true);
  });
});
