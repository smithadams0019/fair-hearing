import fc from 'fast-check';
import { evaluate, evaluateTransition } from '../src/engine/evaluate';
import { addDays } from '../src/engine/calendar/workingDays';
import type { CaseFacts, EventKind, ProcEvent, RuleSetId } from '../src/engine/types';

const kinds: EventKind[] = [
  'concern_raised', 'investigation', 'notice_sent', 'hearing_proposed', 'hearing_held', 'employee_absent', 'decision_sent',
  'appeal_offered', 'appeal_lodged', 'appeal_heard', 'appeal_outcome_sent', 'companion_postponement_requested', 'companion_postponement_refused',
];
const people = ['p-a', 'p-b', 'p-c'];

const eventArb = fc.record({
  kind: fc.constantFrom(...kinds),
  day: fc.integer({ min: 0, max: 120 }),
  by: fc.option(fc.constantFrom(...people), { nil: undefined }),
  happened: fc.option(fc.boolean(), { nil: undefined }),
  flags: fc.record({ a: fc.option(fc.boolean(), { nil: undefined }), b: fc.option(fc.boolean(), { nil: undefined }), c: fc.option(fc.boolean(), { nil: undefined }) }),
  outcome: fc.constantFrom('dismissal', 'warning', 'final_warning', 'no_action') as fc.Arbitrary<ProcEvent['outcome']>,
  meetingGap: fc.integer({ min: 1, max: 15 }),
  altGap: fc.integer({ min: 1, max: 15 }),
});

const caseArb = fc.record({
  events: fc.array(eventArb, { maxLength: 14 }),
  nation: fc.constantFrom('england-and-wales', 'scotland') as fc.Arbitrary<CaseFacts['nation']>,
  ruleSetId: fc.constantFrom('UK-ACAS-DG-2015', 'UK-ACAS-DG-2026-DRAFT') as fc.Arbitrary<RuleSetId>,
  gross: fc.boolean(),
}).map(({ events, nation, ruleSetId, gross }): CaseFacts => ({
  caseType: 'disciplinary',
  nation,
  ruleSetId,
  grossMisconduct: gross,
  parties: [
    { id: 'p-a', role: 'investigator', label: 'Manager A', accountId: 'a' },
    { id: 'p-b', role: 'hearing_officer', label: 'Manager B', accountId: 'b' },
    { id: 'p-c', role: 'appeal_officer', label: 'Manager C', accountId: 'c' },
  ],
  events: events.map((e, i) => {
    const on = addDays('2026-09-01', e.day);
    return {
      id: `e${i}`,
      kind: e.kind,
      on,
      source: 'rail',
      ...(e.by ? { by: e.by } : {}),
      ...(e.happened === false ? { happened: false } : {}),
      notice: { concern: e.flags.a, evidence: e.flags.b, rightToBeAccompanied: e.flags.c },
      decision: { inWriting: e.flags.a, reasons: e.flags.b, rightOfAppeal: e.flags.c },
      ...(e.kind === 'decision_sent' ? { outcome: e.outcome } : {}),
      ...(e.kind === 'hearing_proposed' || e.kind === 'companion_postponement_requested' ? { meetingOn: addDays(on, e.meetingGap) } : {}),
      ...(e.kind === 'companion_postponement_requested' ? { alternativeOn: addDays(on, e.meetingGap + e.altGap) } : {}),
    } as ProcEvent;
  }),
}));

const asOf = '2027-03-01';
const runs = { numRuns: 1000 };

describe('engine properties (1,000 random cases each)', () => {
  it('is deterministic', () => {
    fc.assert(fc.property(caseArb, (f) => {
      expect(evaluate(f, asOf)).toEqual(evaluate(f, asOf));
    }), runs);
  });

  it("doesn't depend on the order events were recorded in", () => {
    fc.assert(
      fc.property(caseArb, fc.integer(), (raw, seed) => {
        // Steps recorded on the same day keep their recording order; across days, order must not matter.
        const seen = new Set<string | null>();
        const f = { ...raw, events: raw.events.filter((e) => (seen.has(e.on) ? false : (seen.add(e.on), true))) };
        const shuffled = { ...f, events: [...f.events].sort((a, b) => ((a.id.charCodeAt(1) * seed) % 7) - ((b.id.charCodeAt(1) * seed) % 7)) };
        const a = evaluate(f, asOf);
        const b = evaluate(shuffled, asOf);
        expect(b.results).toEqual(a.results);
        expect(b.status).toBe(a.status);
      }),
      runs,
    );
  });

  it('ignores events dated after the day asked about', () => {
    fc.assert(
      fc.property(caseArb, fc.integer({ min: 0, max: 120 }), (f, cut) => {
        const day = addDays('2026-09-01', cut);
        const trimmed = { ...f, events: f.events.filter((e) => e.on !== null && e.on <= day) };
        expect(evaluate(f, day)).toEqual(evaluate(trimmed, day));
      }),
      runs,
    );
  });

  it('refuses only with a breached refusing rule, and every refusal cites a paragraph in under 300 characters', () => {
    fc.assert(
      fc.property(caseArb, fc.constantFrom('outcome', 'dismissal', 'appeal_decided', 'close') as fc.Arbitrary<'outcome'>, (f, t) => {
        const r = evaluateTransition(f, t, asOf);
        if (r.allow) return;
        expect(r.message.length).toBeLessThanOrEqual(300);
        expect(r.message).toMatch(/¶\d|s\.10/);
        for (const id of r.ruleIds) expect(r.evaluation.breaches.some((b) => b.ruleId === id)).toBe(true);
      }),
      runs,
    );
  });

  it('a 40-character override always lets the overridden rule through', () => {
    fc.assert(
      fc.property(caseArb, (f) => {
        const r = evaluateTransition(f, 'outcome', asOf);
        if (r.allow) return;
        const overridden = { ...f, overrides: r.ruleIds.map((ruleId) => ({ ruleId, reason: 'x'.repeat(40), actor: 'hr', at: asOf })) };
        expect(evaluateTransition(overridden, 'outcome', asOf).allow).toBe(true);
      }),
      runs,
    );
  });

  it('in findings mode never breaches more rules than in record mode', () => {
    fc.assert(
      fc.property(caseArb, (f) => {
        const rec = new Set(evaluate(f, asOf, { mode: 'record' }).breaches.map((b) => b.ruleId));
        // the one deliberate difference: on the live record a re-sent invitation replaces the first, while findings
        // describe the first, so what the invitation said can differ between the modes when there are two
        const resent = f.events.filter((e) => e.kind === 'notice_sent').length > 1;
        for (const b of evaluate(f, asOf, { mode: 'findings' }).breaches) {
          if (resent && /-(evidence|right-accompanied)$/.test(b.ruleId)) continue;
          expect(rec.has(b.ruleId)).toBe(true);
        }
      }),
      runs,
    );
  });

  it('switches off completely for redundancy dismissals', () => {
    fc.assert(fc.property(caseArb, (f) => {
      expect(evaluateTransition({ ...f, redundancy: true }, 'outcome', asOf).allow).toBe(true);
    }), runs);
  });

  it('the 2015 Code and the 2026 draft differ only on the paragraphs the draft changed', () => {
    fc.assert(
      fc.property(caseArb, (f) => {
        const a = evaluate({ ...f, ruleSetId: 'UK-ACAS-DG-2015' }, asOf, { mode: 'findings' });
        const b = evaluate({ ...f, ruleSetId: 'UK-ACAS-DG-2026-DRAFT' }, asOf, { mode: 'findings' });
        const strip = (id: string) => id.replace(/^DG2015-|^D26-/, '');
        const va = new Map(a.results.map((r) => [strip(r.ruleId), r.verdict]));
        for (const r of b.results) {
          const k = strip(r.ruleId);
          if (k === 'companion-longer') continue;
          expect([k, r.verdict]).toEqual([k, va.get(k)]);
        }
      }),
      runs,
    );
  });
});
