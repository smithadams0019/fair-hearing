import { f1, quantile, wilson } from '../eval/stats';
import { scoreRun, predictFlags, type Prediction } from '../eval/score';
import type { GoldLabel } from '../eval/evalTypes';
import { quoteIn, diff } from '../eval/runEval';
import { slaTimerFlags } from '../eval/slaTimer';
import type { CaseFacts } from '../src/engine/types';

function gold(id: string, found: string[], rejected: string[] = [], uplift = false): GoldLabel {
  return {
    judgmentId: id, caseNo: '1/2020', url: 'https://www.gov.uk/x', split: 'training', decisionDate: '2020-06-01',
    upliftConsidered: uplift, upliftApplied: uplift, upliftPct: uplift ? 20 : null,
    codeBreachesFound: found, breachesRejected: rejected, quotes: [], labeller: 'test',
  };
}

function pred(id: string, verdicts: Record<string, 'breached' | 'met' | 'silent'>): Prediction {
  return { judgmentId: id, verdicts, results: Object.entries(verdicts).map(([ruleId, verdict]) => ({ ruleId, verdict, reason: '', on: null })) };
}

describe('Wilson interval', () => {
  it('matches the textbook value for 8 of 10', () => {
    const p = wilson(8, 10);
    expect(p.rate).toBe(0.8);
    expect(p.ci95?.[0]).toBeCloseTo(0.4902, 3);
    expect(p.ci95?.[1]).toBeCloseTo(0.9433, 3);
  });
  it('is empty for n = 0', () => {
    expect(wilson(0, 0)).toEqual({ k: 0, n: 0, rate: null, ci95: null });
  });
  it('stays inside 0..1 at the edges', () => {
    expect(wilson(0, 5).ci95?.[0]).toBe(0);
    expect(wilson(5, 5).ci95?.[1]).toBe(1);
  });
});

describe('quantile and F1', () => {
  it('interpolates like numpy', () => {
    expect(quantile([5, 10, 15, 20, 25], 0.25)).toBe(10);
    expect(quantile([10, 20], 0.5)).toBe(15);
    expect(quantile([], 0.5)).toBeNull();
  });
  it('computes F1', () => {
    expect(f1(0.5, 1)).toBeCloseTo(0.6667, 4);
    expect(f1(null, 1)).toBeNull();
  });
});

describe('scoring from stored predictions', () => {
  const g = [
    gold('a', ['DG2015-dismissal-appeal', 'DG2015-hearing'], ['DG2015-written-notice'], true),
    gold('b', ['DG2015-appeal-independent'], [], true),
    gold('c', [], ['DG2015-hearing'], false),
  ];
  const preds = new Map<string, Prediction>([
    ['a', pred('a', { 'DG2015-dismissal-appeal': 'breached', 'DG2015-hearing': 'silent', 'DG2015-written-notice': 'met', 'DG2015-evidence': 'breached' })],
    ['b', pred('b', { 'DG2015-appeal-independent': 'met' })],
    ['c', pred('c', { 'DG2015-hearing': 'breached' })],
  ]);
  const m = scoreRun(g, preds, null, null);
  it('counts addressed and scored pairs', () => {
    expect(m.addressedPairs).toBe(5);
    expect(m.scoredPairs).toBe(4);
  });
  it('recall on scored pairs excludes silent ones; recall on all found includes them', () => {
    expect(m.recallScored).toMatchObject({ k: 1, n: 2 });
    expect(m.recallAllFound).toMatchObject({ k: 1, n: 3 });
  });
  it('a flag on a rejected breach is a false positive; a flag on an unaddressed rule is listed separately', () => {
    expect(m.precision).toMatchObject({ k: 1, n: 2 });
    expect(m.unaddressed).toEqual([{ judgmentId: 'a', ruleId: 'DG2015-evidence' }]);
    expect(m.unaddressedFlags.count).toBe(1);
  });
  it('uplift exposure is any breach flag against the applied uplift', () => {
    expect(m.upliftExposure).toMatchObject({ tp: 1, fn: 1, fp: 1, tn: 0 });
  });
  it('per-family numbers add up to the totals', () => {
    const fams = Object.values(m.perFamily);
    expect(fams.reduce((a, f) => a + f.addressedPairs, 0)).toBe(m.addressedPairs);
    expect(fams.reduce((a, f) => a + f.scoredPairs, 0)).toBe(m.scoredPairs);
  });
  it('baseline flags become breached verdicts', () => {
    expect(predictFlags('x', ['DG2015-hearing']).verdicts).toEqual({ 'DG2015-hearing': 'breached' });
  });
});

describe('SLA timer baseline', () => {
  const base: CaseFacts = { caseType: 'disciplinary', nation: 'england-and-wales', ruleSetId: 'UK-ACAS-DG-2015', parties: [], events: [] };
  it('flags a hearing more than 10 working days after the notice', () => {
    const f = { ...base, events: [
      { id: 'e1', kind: 'notice_sent' as const, on: '2020-01-06', source: 'replay' as const },
      { id: 'e2', kind: 'hearing_held' as const, on: '2020-01-24', source: 'replay' as const },
    ] };
    expect(slaTimerFlags(f)).toEqual(['DG2015-hearing']);
  });
  it('does not flag a hearing inside the window', () => {
    const f = { ...base, events: [
      { id: 'e1', kind: 'notice_sent' as const, on: '2020-01-06', source: 'replay' as const },
      { id: 'e2', kind: 'hearing_held' as const, on: '2020-01-13', source: 'replay' as const },
    ] };
    expect(slaTimerFlags(f)).toEqual([]);
  });
});

describe('quote and diff helpers', () => {
  it('matches quotes with whitespace normalised', () => {
    expect(quoteIn('the appeal  was\nheard', 'x the appeal was heard by Manager A')).toBe(true);
    expect(quoteIn('the appeal was upheld', 'the appeal was heard')).toBe(false);
  });
  it('reports changed numbers', () => {
    expect(diff({ a: 1, b: { c: 2 } }, { a: 1, b: { c: 3 } })).toEqual(['/b/c: published 3 -> now 2']);
    expect(diff({ a: 1 }, { a: 1 })).toEqual([]);
  });
});
