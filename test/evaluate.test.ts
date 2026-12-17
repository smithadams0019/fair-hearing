import { evaluate, evaluateTransition } from '../src/engine/evaluate';
import { cleanDismissal, ev, people, withEvents, without } from './caseBuilder';
import type { CaseFacts, RuleSetId } from '../src/engine/types';

const sets: RuleSetId[] = ['UK-ACAS-DG-2015', 'UK-ACAS-DG-2026-DRAFT'];
const pre = (s: RuleSetId) => (s === 'UK-ACAS-DG-2015' ? 'DG2015' : 'D26');

describe.each(sets)('disciplinary procedure under %s', (set) => {
  const asOf = '2026-11-30';

  it('lets a case done by the book through to the outcome', () => {
    const r = evaluateTransition(cleanDismissal(set), 'outcome', asOf);
    expect(r.allow).toBe(true);
    expect(r.evaluation.status).not.toBe('held');
  });

  it('refuses the outcome when no hearing was held', () => {
    const r = evaluateTransition(without(cleanDismissal(set), 'hearing_held'), 'outcome', asOf);
    expect(r.allow).toBe(false);
    expect(r.ruleIds).toContain(`${pre(set)}-hearing`);
    expect(r.message).toMatch(/hearing/);
  });

  it('refuses the outcome when no written notice was sent', () => {
    const r = evaluateTransition(without(cleanDismissal(set), 'notice_sent'), 'outcome', asOf);
    expect(r.allow).toBe(false);
    expect(r.ruleIds).toContain(`${pre(set)}-written-notice`);
  });

  it('refuses when the invitation left out the right to be accompanied', () => {
    const f = cleanDismissal(set);
    f.events = f.events.map((e) => (e.kind === 'notice_sent' ? { ...e, notice: { ...e.notice, rightToBeAccompanied: false } } : e));
    const r = evaluateTransition(f, 'outcome', asOf);
    expect(r.ruleIds).toContain(`${pre(set)}-right-accompanied`);
  });

  it('refuses a dismissal letter with no right of appeal (¶22 / ¶43)', () => {
    const f = cleanDismissal(set);
    f.events = f.events.map((e) => (e.kind === 'decision_sent' ? { ...e, decision: { inWriting: true, reasons: true } } : e));
    const r = evaluateTransition(f, 'outcome', asOf);
    expect(r.allow).toBe(false);
    expect(r.ruleIds).toEqual([`${pre(set)}-dismissal-appeal`]);
    expect(r.message).toContain(set === 'UK-ACAS-DG-2015' ? '¶22' : '¶43');
    expect(r.evaluation.statusLabel).toBe(set === 'UK-ACAS-DG-2015' ? 'Held ¶22' : 'Held ¶43');
  });

  it('in findings mode, a step the facts never mention is silent, not missed', () => {
    const f = without(cleanDismissal(set), 'notice_sent');
    const e = evaluate(f, asOf, { mode: 'findings' });
    expect(e.results.find((r) => r.ruleId === `${pre(set)}-written-notice`)?.verdict).toBe('silent');
  });

  it('refuses the appeal decision when the investigator hears the appeal', () => {
    const f = withEvents(
      cleanDismissal(set),
      ev('appeal_lodged', '2026-11-25'),
      ev('appeal_heard', '2026-12-03', { by: 'p-inv' }),
    );
    const r = evaluateTransition(f, 'appeal_decided', '2026-12-04');
    expect(r.allow).toBe(false);
    expect(r.message).toContain('Manager A carried out the investigation');
    expect(r.message).toContain(set === 'UK-ACAS-DG-2015' ? '¶27' : '¶48');
    expect(r.message!.length).toBeLessThanOrEqual(300);
  });

  it('lets a fresh appeal manager decide the appeal', () => {
    const f: CaseFacts = withEvents(
      { ...cleanDismissal(set), parties: [...cleanDismissal(set).parties, people.appealFresh!] },
      ev('appeal_lodged', '2026-11-25'),
      ev('appeal_heard', '2026-12-03', { by: 'p-app' }),
    );
    expect(evaluateTransition(f, 'appeal_decided', '2026-12-04').allow).toBe(true);
  });

  it('accepts an override reason of 40 characters or more and keeps a record', () => {
    const f = withEvents(cleanDismissal(set), ev('appeal_lodged', '2026-11-25'), ev('appeal_heard', '2026-12-03', { by: 'p-inv' }));
    f.overrides = [{ ruleId: `${pre(set)}-appeal-independent`, reason: 'Sole director; no other manager exists in this business.', actor: 'hr', at: '2026-12-03' }];
    const r = evaluateTransition(f, 'appeal_decided', '2026-12-04');
    expect(r.allow).toBe(true);
    expect(r.evaluation.results.find((x) => x.verdict === 'overridden')).toBeTruthy();
  });

  it('ignores a short override reason', () => {
    const f = withEvents(cleanDismissal(set), ev('appeal_lodged', '2026-11-25'), ev('appeal_heard', '2026-12-03', { by: 'p-inv' }));
    f.overrides = [{ ruleId: `${pre(set)}-appeal-independent`, reason: 'no one else', actor: 'hr', at: '2026-12-03' }];
    expect(evaluateTransition(f, 'appeal_decided', '2026-12-04').allow).toBe(false);
  });

  it('switches off for redundancy dismissals', () => {
    const e = evaluate({ ...cleanDismissal(set), redundancy: true }, asOf);
    expect(e.applies).toBe(false);
    expect(e.status).toBe('not_applicable');
    expect(evaluateTransition({ ...cleanDismissal(set), redundancy: true }, 'outcome', asOf).allow).toBe(true);
  });

  it('allows a decision on the evidence after two missed meetings (¶25 / ¶36)', () => {
    const f = withEvents(without(cleanDismissal(set), 'hearing_held'), ev('employee_absent', '2026-11-19'), ev('employee_absent', '2026-11-20'));
    expect(evaluateTransition(f, 'outcome', asOf).allow).toBe(true);
  });

  it('only counts events up to the date asked about', () => {
    const e = evaluate(cleanDismissal(set), '2026-11-15');
    expect(e.stations.find((s) => s.id === 'hearing')?.state).toBe('due');
    expect(e.nextDate).toBe('2026-11-19');
    expect(e.statusLabel).toBe('Next: Thu 19 Nov');
  });
});

describe('the companion postponement (ERelA 1999 s.10)', () => {
  const base = (): CaseFacts => {
    const f = without(cleanDismissal(), 'hearing_held');
    f.events = f.events.filter((e) => e.kind !== 'decision_sent');
    return f;
  };

  it('requires the move when the new time is inside the five working days', () => {
    const f = withEvents(base(), ev('companion_postponement_requested', '2026-12-21', { meetingOn: '2026-12-24', alternativeOn: '2027-01-05' }));
    const r = evaluate(f, '2026-12-22').results.find((x) => x.ruleId === 'DG2015-companion-postpone');
    expect(r?.verdict).toBe('met');
    expect(r?.reason).toContain('Tue 5 Jan 2027');
  });

  it('is breached when the hearing goes ahead anyway', () => {
    const f = withEvents(
      base(),
      ev('companion_postponement_requested', '2026-12-21', { meetingOn: '2026-12-24', alternativeOn: '2027-01-05' }),
      ev('hearing_held', '2026-12-24', { by: 'p-hear' }),
      ev('decision_sent', '2026-12-29', { outcome: 'dismissal', decision: { inWriting: true, reasons: true, rightOfAppeal: true } }),
    );
    const r = evaluateTransition(f, 'outcome', '2026-12-30');
    expect(r.allow).toBe(false);
    expect(r.ruleIds).toContain('DG2015-companion-postpone');
  });

  it("doesn't apply when the new time is outside the window (2015 Code)", () => {
    const f = withEvents(base(), ev('companion_postponement_requested', '2026-12-21', { meetingOn: '2026-12-24', alternativeOn: '2027-01-06' }));
    expect(evaluate(f, '2026-12-22').results.find((x) => x.ruleId === 'DG2015-companion-postpone')?.verdict).toBe('not_applicable');
  });

  it('warns under the draft Code when a longer postponement is refused in a dismissal case (¶86)', () => {
    const f: CaseFacts = {
      ...withEvents(
        base(),
        ev('companion_postponement_requested', '2026-12-21', { meetingOn: '2026-12-24', alternativeOn: '2027-01-08' }),
        ev('companion_postponement_refused', '2026-12-22'),
      ),
      ruleSetId: 'UK-ACAS-DG-2026-DRAFT',
      grossMisconduct: true,
    };
    const e = evaluate(f, '2026-12-23');
    expect(e.results.find((x) => x.ruleId === 'D26-companion-longer')?.verdict).toBe('breached');
    expect(e.results.find((x) => x.ruleId === 'D26-companion-postpone')?.verdict).toBe('not_applicable');
  });
});

describe('grievances', () => {
  const g = (): CaseFacts => ({
    caseType: 'grievance',
    nation: 'scotland',
    ruleSetId: 'UK-ACAS-DG-2015',
    parties: [
      { id: 'p-emp', role: 'complainant', label: 'The employee' },
      { id: 'p-subj', role: 'subject', label: 'Manager A', accountId: 'acc-a' },
      { id: 'p-hand', role: 'grievance_handler', label: 'Manager B', accountId: 'acc-b' },
    ],
    events: [ev('grievance_raised', '2026-10-01')],
  });

  it('refuses when the handler is the person the grievance is about (¶32)', () => {
    const f = g();
    f.parties[2] = { id: 'p-hand', role: 'grievance_handler', label: 'Manager A', accountId: 'acc-a' };
    const r = evaluateTransition(withEvents(f, ev('grievance_meeting', '2026-10-08')), 'grievance_outcome', '2026-10-10');
    expect(r.ruleIds).toContain('DG2015-g-handler');
  });

  it('refuses an outcome with no meeting (¶33)', () => {
    const f = withEvents(g(), ev('grievance_outcome_sent', '2026-10-09', { outcome: 'grievance_rejected', decision: { inWriting: true, rightOfAppeal: true } }));
    expect(evaluateTransition(f, 'grievance_outcome', '2026-10-10').ruleIds).toContain('DG2015-g-meeting');
  });

  it('closes with nothing to appeal when the grievance is upheld', () => {
    const f = withEvents(g(), ev('grievance_meeting', '2026-10-08'), ev('grievance_outcome_sent', '2026-10-09', { outcome: 'grievance_upheld', decision: { inWriting: true, rightOfAppeal: true } }));
    const e = evaluate(f, '2026-10-10');
    expect(e.stations.filter((s) => s.id.startsWith('appeal')).every((s) => s.state === 'not_applicable')).toBe(true);
    expect(e.status).toBe('closed');
  });
});

describe('who decided the appeal counts too (¶27)', () => {
  it('refuses when the dismissing manager signs the appeal outcome someone else heard', () => {
    const f: CaseFacts = withEvents(
      { ...cleanDismissal(), parties: [...cleanDismissal().parties, { id: 'p-cons', role: 'appeal_officer', label: 'A consultant' }] },
      ev('appeal_lodged', '2026-11-25'),
      ev('appeal_heard', '2026-12-03', { by: 'p-cons' }),
      ev('appeal_outcome_sent', '2026-12-10', { by: 'p-dec' }),
    );
    const r = evaluate(f, '2026-12-11').results.find((x) => x.ruleId === 'DG2015-appeal-independent');
    expect(r?.verdict).toBe('breached');
    expect(r?.reason).toContain('who decided the appeal');
  });
});
