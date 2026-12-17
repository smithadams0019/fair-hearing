import { evaluate, evaluateTransition } from '../src/engine/evaluate';
import { shiftCase } from '../src/engine/dateShift';
import { portalView } from '../src/engine/portalView';
import { replayFrames, targetForRule } from '../src/engine/replay';
import { findRule, getRuleSet } from '../src/engine/ruleSets';
import { upliftBand, statKey } from '../src/engine/band';
import { cleanDismissal, ev, withEvents } from './caseBuilder';
import type { CaseFacts } from '../src/engine/types';

const grievance = (...events: ReturnType<typeof ev>[]): CaseFacts => ({
  caseType: 'grievance',
  nation: 'england-and-wales',
  ruleSetId: 'UK-ACAS-DG-2015',
  parties: [
    { id: 'g-emp', role: 'complainant', label: 'The employee' },
    { id: 'g-subj', role: 'subject', label: 'Manager A' },
    { id: 'g-hand', role: 'grievance_handler', label: 'Manager B' },
  ],
  events: [ev('grievance_raised', '2026-10-01'), ...events],
});
const verdict = (f: CaseFacts, id: string, mode: 'record' | 'findings' = 'record') => evaluate(f, '2026-12-31', { mode }).results.find((r) => r.ruleId === id);

describe('grievance rules, every branch', () => {
  it('meeting: met, denied, missing before a decision, not yet due', () => {
    expect(verdict(grievance(ev('grievance_meeting', '2026-10-05')), 'DG2015-g-meeting')?.verdict).toBe('met');
    expect(verdict(grievance(ev('grievance_meeting', null, { happened: false })), 'DG2015-g-meeting')?.verdict).toBe('breached');
    expect(verdict(grievance(ev('grievance_outcome_sent', '2026-10-09')), 'DG2015-g-meeting')?.verdict).toBe('breached');
    expect(verdict(grievance(ev('grievance_outcome_sent', '2026-10-09')), 'DG2015-g-meeting', 'findings')?.verdict).toBe('silent');
    expect(verdict(grievance(), 'DG2015-g-meeting')?.verdict).toBe('not_applicable');
  });
  it('decision: in writing with appeal, without, by an appeal-offered step, unknown', () => {
    const out = (d: object) => ev('grievance_outcome_sent', '2026-10-09', { outcome: 'grievance_rejected', decision: d });
    expect(verdict(grievance(out({ inWriting: true, rightOfAppeal: true })), 'DG2015-g-decision')?.verdict).toBe('met');
    expect(verdict(grievance(out({ inWriting: false })), 'DG2015-g-decision')?.verdict).toBe('breached');
    expect(verdict(grievance(out({ rightOfAppeal: false })), 'DG2015-g-decision')?.verdict).toBe('breached');
    expect(verdict(grievance(out({}), ev('appeal_offered', '2026-10-10')), 'DG2015-g-decision')?.verdict).toBe('met');
    expect(verdict(grievance(out({})), 'DG2015-g-decision', 'findings')?.verdict).toBe('silent');
    expect(verdict(grievance(), 'DG2015-g-decision')?.verdict).toBe('not_applicable');
  });
  it('handler: no handler named yet', () => {
    const f = grievance();
    f.parties = f.parties.filter((p) => p.role !== 'grievance_handler');
    expect(verdict(f, 'DG2015-g-handler')?.verdict).toBe('silent');
  });
  it('appeal result: sent, denied, waiting', () => {
    const base = [ev('grievance_meeting', '2026-10-05'), ev('grievance_outcome_sent', '2026-10-09', { decision: { inWriting: true, rightOfAppeal: true } }), ev('appeal_lodged', '2026-10-12'), ev('appeal_heard', '2026-10-20')];
    expect(verdict(grievance(...base, ev('appeal_outcome_sent', '2026-10-25')), 'DG2015-g-appeal-result')?.verdict).toBe('met');
    expect(verdict(grievance(...base, ev('appeal_outcome_sent', null, { happened: false })), 'DG2015-g-appeal-result')?.verdict).toBe('breached');
    expect(verdict(grievance(...base), 'DG2015-g-appeal-result')?.verdict).toBe('silent');
  });
});

describe('disciplinary branches the main suite skips', () => {
  it('investigation denied, written notice denied, hearing denied, decision not in writing', () => {
    expect(verdict(withEvents(cleanDismissal(), ev('investigation', null, { happened: false })), 'DG2015-investigate')?.verdict).toBe('met');
    const noInv = { ...cleanDismissal(), events: cleanDismissal().events.filter((e) => e.kind !== 'investigation') };
    expect(verdict(withEvents(noInv, ev('investigation', null, { happened: false })), 'DG2015-investigate')?.verdict).toBe('breached');
    const noNotice = { ...cleanDismissal(), events: cleanDismissal().events.filter((e) => e.kind !== 'notice_sent') };
    expect(verdict(withEvents(noNotice, ev('notice_sent', null, { happened: false })), 'DG2015-written-notice')?.verdict).toBe('breached');
    const noHearing = { ...cleanDismissal(), events: cleanDismissal().events.filter((e) => e.kind !== 'hearing_held') };
    expect(verdict(withEvents(noHearing, ev('hearing_held', null, { happened: false })), 'DG2015-hearing')?.verdict).toBe('breached');
    const f = cleanDismissal();
    f.events = f.events.map((e) => (e.kind === 'decision_sent' ? { ...e, decision: { inWriting: false } } : e));
    expect(verdict(f, 'DG2015-decision-writing')?.verdict).toBe('breached');
  });
  it('the same person investigating and hearing is a warning (¶6), not a refusal', () => {
    const f = cleanDismissal();
    f.events = f.events.map((e) => (e.kind === 'hearing_held' ? { ...e, by: 'p-inv' } : e));
    expect(verdict(f, 'DG2015-separate-investigator')?.verdict).toBe('breached');
    expect(evaluateTransition(f, 'outcome', '2026-12-31').allow).toBe(true);
  });
  it('a dismissal with no reasons given', () => {
    const f = cleanDismissal();
    f.events = f.events.map((e) => (e.kind === 'decision_sent' ? { ...e, decision: { inWriting: true, reasons: false } } : e));
    expect(verdict(f, 'DG2015-dismissal-appeal')?.reason).toContain('reasons');
  });
  it('a warning with the right of appeal, and no action means nothing to appeal', () => {
    const w = cleanDismissal();
    w.events = w.events.map((e) => (e.kind === 'decision_sent' ? { ...e, outcome: 'warning' as const } : e));
    expect(verdict(w, 'DG2015-appeal-any')?.verdict).toBe('met');
    const n = cleanDismissal();
    n.events = n.events.map((e) => (e.kind === 'decision_sent' ? { ...e, outcome: 'no_action' as const } : e));
    const e = evaluate(n, '2026-12-31');
    expect(e.status).toBe('closed');
    expect(e.stations.find((s) => s.id === 'appeal_offered')?.state).toBe('not_applicable');
  });
  it('a collective grievance is outside the Code (¶47)', () => {
    expect(evaluate({ ...grievance(), collective: true }, '2026-12-31').notApplicableReason).toContain('¶47');
  });
});

describe('helpers', () => {
  it('moves overrides with the case', () => {
    const f = { ...cleanDismissal(), overrides: [{ ruleId: 'x', reason: 'y', actor: 'z', at: '2026-11-23' }] };
    expect(shiftCase(f, '2027-01-05').facts.overrides?.[0]?.at).toBe('2027-01-05');
    expect(shiftCase({ ...f, events: [] }, '2027-01-05').facts.events).toEqual([]);
  });
  it('tells the employee their postponement request went through', () => {
    const f = withEvents(
      { ...cleanDismissal(), events: cleanDismissal().events.filter((e) => !['hearing_held', 'decision_sent'].includes(e.kind)) },
      ev('companion_postponement_requested', '2026-11-13', { meetingOn: '2026-11-19', alternativeOn: '2026-11-24' }),
    );
    expect(portalView(f, '2026-11-14').nextLine).toContain('You asked to move your meeting to Tue 24 Nov 2026');
  });
  it('maps rules to the step they guard, and knows unknown rules are unknown', () => {
    expect(targetForRule('DG2015-appeal-independent')).toBe('appeal_decided');
    expect(targetForRule('DG2015-investigate')).toBeNull();
    expect(targetForRule('nope')).toBeNull();
    expect(findRule('nope')).toBeUndefined();
    expect(() => getRuleSet('nope' as never)).toThrow();
    expect(statKey('nope')).toBe('nope');
    expect(statKey('D26-appeal-independent')).toBe('DG2015-appeal-independent');
  });
  it('a band needs evidence behind it', () => {
    expect(upliftBand([{ ruleId: 'DG2015-hearing', verdict: 'breached', reason: '', on: null }], { split: 't', builtAt: null, nJudgments: 0, rules: { 'DG2015-hearing': { nJudgments: 2, nUplift: 0, p25: null, median: null, p75: null, judgments: [] } } })).toBeNull();
  });
  it('replays a case with no refusals to the end', () => {
    expect(replayFrames(cleanDismissal()).every((f) => f.refusal === null)).toBe(true);
  });
});

describe('independence details', () => {
  it('ignores HR and companion roles, and keeps the quote of a replayed step', async () => {
    const { independence } = await import('../src/engine/independence');
    const f = cleanDismissal();
    f.parties = [...f.parties, { id: 'p-hr', role: 'hr', label: 'HR', accountId: 'acc-hr' }, { id: 'p-comp', role: 'companion', label: 'Rep', accountId: 'acc-hr' }];
    expect(independence(f, { accountId: 'acc-hr', label: 'HR' }, 'appeal_officer').verdict).toBe('independent');
    f.events = f.events.map((e) => (e.kind === 'investigation' ? { ...e, source: 'replay', quote: 'Manager A interviewed the witnesses.' } : e));
    const r = independence(f, { partyId: 'p-inv', label: 'Manager A' }, 'appeal_officer');
    expect(r.reasons[0]).toMatchObject({ source: 'replay', ref: 'Manager A interviewed the witnesses.' });
  });
  it('sorts dated evidence oldest first', async () => {
    const { independence } = await import('../src/engine/independence');
    const r = independence(cleanDismissal(), { label: 'X', accountId: 'nobody' }, 'appeal_officer', [
      { source: 'jira', what: 'b', on: '2026-12-02', weight: 'fail' },
      { source: 'jira', what: 'a', on: '2026-12-01', weight: 'fail' },
      { source: 'jira', what: 'c', on: null, weight: 'fail' },
    ]);
    expect(r.reasons.map((x) => x.what)).toEqual(['a', 'b', 'c']);
  });
  it('canonical JSON sorts keys and drops undefined', async () => {
    const { canonical } = await import('../src/engine/auditChain');
    expect(canonical({ b: 1, a: undefined, c: [null, { z: 1, y: 2 }] })).toBe('{"b":1,"c":[null,{"y":2,"z":1}]}');
    expect(canonical(undefined)).toBe('null');
  });
});

describe('engine request 2: a notice known only by its content', () => {
  it('breaches the right to be accompanied without counting as the written notice', () => {
    const f = { ...cleanDismissal(), events: [...cleanDismissal().events.filter((e) => e.kind !== 'notice_sent'), ev('notice_sent', null, { contentOnly: true, notice: { rightToBeAccompanied: false } })] };
    const e = evaluate(f, '2026-12-31', { mode: 'findings' });
    expect(e.results.find((r) => r.ruleId === 'DG2015-right-accompanied')?.verdict).toBe('breached');
    expect(e.results.find((r) => r.ruleId === 'DG2015-written-notice')?.verdict).toBe('silent');
    expect(e.stations.find((s) => s.id === 'written_notice')?.state).not.toBe('done');
  });
  it("treats a replayed step's unstated detail as silent even on a live case", () => {
    const f = cleanDismissal();
    f.events = f.events.map((e) => (e.kind === 'notice_sent' ? { ...e, source: 'replay' as const, notice: { concern: true } } : e));
    expect(evaluate(f, '2026-12-31').results.find((r) => r.ruleId === 'DG2015-right-accompanied')?.verdict).toBe('silent');
  });
});
