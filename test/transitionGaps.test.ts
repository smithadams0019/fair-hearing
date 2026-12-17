import { describe, expect, it } from 'vitest';
import { evaluateTransition } from '../src/engine/evaluate';
import { cleanDismissal, ev, people, withEvents } from './caseBuilder';
import type { CaseFacts, RuleSetId } from '../src/engine/types';

const sets: RuleSetId[] = ['UK-ACAS-DG-2015', 'UK-ACAS-DG-2026-DRAFT'];
const asOf = '2026-11-30';

const bare = (set: RuleSetId, ...events: CaseFacts['events']): CaseFacts => ({
  caseType: 'disciplinary', nation: 'england-and-wales', ruleSetId: set, parties: [people.employee!], events,
});

describe.each(sets)('moving a case on with steps missing, %s', (set) => {
  it('refuses an outcome when nothing at all is on record', () => {
    for (const target of ['outcome', 'dismissal'] as const) {
      const r = evaluateTransition(bare(set, ev('concern_raised', '2026-11-02')), target, asOf);
      expect(r.allow).toBe(false);
      expect(r.ruleIds.some((id) => /written-notice|hearing/.test(id))).toBe(true);
    }
  });
  it('refuses an outcome with an invitation but no meeting', () => {
    const r = evaluateTransition(bare(set, ev('concern_raised', '2026-11-02'), ev('notice_sent', '2026-11-12', { notice: { concern: true, evidence: true, timeAndVenue: true, rightToBeAccompanied: true } })), 'outcome', asOf);
    expect(r.allow).toBe(false);
    expect(r.ruleIds.some((id) => id.endsWith('-hearing'))).toBe(true);
  });
  it('still lets a case with no decision close (no action taken)', () => {
    expect(evaluateTransition(bare(set, ev('concern_raised', '2026-11-02')), 'close', asOf).allow).toBe(true);
  });
  it('refuses to close a dismissal that gave no right of appeal, as the outcome move does', () => {
    const f = cleanDismissal(set);
    const facts = { ...f, events: f.events.map((e) => (e.kind === 'decision_sent' ? { ...e, decision: { inWriting: true, reasons: true, rightOfAppeal: false } } : e)) };
    expect(evaluateTransition(facts, 'outcome', asOf).allow).toBe(false);
    expect(evaluateTransition(facts, 'close', asOf).allow).toBe(false);
  });
  it('still lets a case done by the book close', () => {
    expect(evaluateTransition(cleanDismissal(set), 'close', asOf).allow).toBe(true);
  });
});

describe('grievance outcome with no meeting', () => {
  it('is refused', () => {
    const g: CaseFacts = { caseType: 'grievance', nation: 'england-and-wales', ruleSetId: 'UK-ACAS-DG-2015', parties: [people.employee!], events: [ev('grievance_raised', '2026-11-02')] };
    expect(evaluateTransition(g, 'grievance_outcome', asOf).allow).toBe(false);
  });
});

describe('an invitation dated after the meeting', () => {
  it('is refused at the outcome on the live record', () => {
    const f = cleanDismissal();
    const facts = { ...f, events: f.events.map((e) => (e.kind === 'notice_sent' ? { ...e, on: '2026-11-20' } : e)) };
    const r = evaluateTransition(facts, 'outcome', asOf);
    expect(r.allow).toBe(false);
    expect(r.ruleIds.some((id) => id.endsWith('written-notice'))).toBe(true);
  });
});

describe('the outcome status for each kind of case', () => {
  it('gives a grievance the grievance checks when it moves to an outcome status', () => {
    const g: CaseFacts = { caseType: 'grievance', nation: 'england-and-wales', ruleSetId: 'UK-ACAS-DG-2015', parties: [people.employee!], events: [ev('grievance_raised', '2026-11-02')] };
    const r = evaluateTransition(g, 'outcome', asOf);
    expect(r.allow).toBe(false);
    expect(r.ruleIds.some((id) => id.includes('g-meeting'))).toBe(true);
  });
});

describe('a decision dated before the meeting', () => {
  it('is refused on the live record', () => {
    const f = cleanDismissal();
    const facts = { ...f, events: f.events.map((e) => (e.kind === 'decision_sent' ? { ...e, on: '2026-11-17' } : e)) };
    const r = evaluateTransition(facts, 'outcome', asOf);
    expect(r.allow).toBe(false);
    expect(r.ruleIds.some((id) => id.endsWith('decision-writing'))).toBe(true);
    expect(r.message).toMatch(/before the meeting/);
  });
  it('goes through once the decision is sent again after the meeting', () => {
    const f = cleanDismissal();
    const early = { ...f, events: f.events.map((e) => (e.kind === 'decision_sent' ? { ...e, on: '2026-11-17' } : e)) };
    const again = { ...early, events: [...early.events, ev('decision_sent', '2026-11-23', { by: 'p-dec', outcome: 'dismissal', decision: { inWriting: true, reasons: true, rightOfAppeal: true } })] };
    expect(evaluateTransition(again, 'outcome', asOf).allow).toBe(true);
  });
});

describe('correcting the record', () => {
  it('a re-sent invitation that names the right to be accompanied clears the hold', () => {
    const f = cleanDismissal();
    const first = { ...f, events: f.events.map((e) => (e.kind === 'notice_sent' ? { ...e, notice: { ...e.notice!, rightToBeAccompanied: false } } : e)) };
    expect(evaluateTransition(first, 'outcome', asOf).allow).toBe(false);
    const resent = withEvents(first, ev('notice_sent', '2026-11-13', { notice: { concern: true, evidence: true, timeAndVenue: true, rightToBeAccompanied: true } }));
    expect(evaluateTransition(resent, 'outcome', asOf).ruleIds.some((id) => id.endsWith('right-accompanied'))).toBe(false);
  });
  it('one missed meeting recorded twice does not remove the need for a meeting', () => {
    const facts = bare('UK-ACAS-DG-2015', ev('concern_raised', '2026-11-02'), ev('notice_sent', '2026-11-12', { notice: { concern: true, evidence: true, timeAndVenue: true, rightToBeAccompanied: true } }),
      ev('employee_absent', '2026-11-19'), ev('employee_absent', '2026-11-19'));
    expect(evaluateTransition(facts, 'outcome', asOf).allow).toBe(false);
    const twoDays = withEvents(facts, ev('employee_absent', '2026-11-26'));
    expect(evaluateTransition(twoDays, 'outcome', asOf).ruleIds.some((id) => id.endsWith('-hearing'))).toBe(false);
  });
});

describe('dismissal letters and open appeals', () => {
  it('a dismissal letter with no reasons is refused even when an appeal was offered', () => {
    const f = cleanDismissal();
    const facts = { ...f, events: f.events.map((e) => (e.kind === 'decision_sent' ? { ...e, decision: { inWriting: true, reasons: false, rightOfAppeal: true } } : e)) };
    const r = evaluateTransition(facts, 'outcome', asOf);
    expect(r.allow).toBe(false);
    expect(r.ruleIds.some((id) => id.endsWith('dismissal-appeal'))).toBe(true);
  });
  it('a case cannot close while a lodged appeal is unheard or its result unsent', () => {
    const lodged = withEvents(cleanDismissal(), ev('appeal_offered', '2026-11-23'), ev('appeal_lodged', '2026-11-25'));
    expect(evaluateTransition(lodged, 'close', asOf).allow).toBe(false);
    const heard = withEvents(lodged, ev('appeal_heard', '2026-11-27', { by: 'p-app' }));
    expect(evaluateTransition({ ...heard, parties: [...heard.parties, people.appealFresh!] }, 'close', asOf).allow).toBe(false);
    const sent = withEvents({ ...heard, parties: [...heard.parties, people.appealFresh!] }, ev('appeal_outcome_sent', '2026-11-30'));
    expect(evaluateTransition(sent, 'close', asOf).allow).toBe(true);
  });
});

describe('a companion postponement inside the window', () => {
  it('tells HR to move the meeting to the time the employee proposed', () => {
    const facts = bare('UK-ACAS-DG-2015', ev('concern_raised', '2026-11-02'),
      ev('notice_sent', '2026-11-20', { notice: { concern: true, evidence: true, timeAndVenue: true, rightToBeAccompanied: true } }),
      ev('hearing_proposed', '2026-11-20', { meetingOn: '2026-12-07' }),
      ev('companion_postponement_requested', '2026-11-30', { meetingOn: '2026-12-07', alternativeOn: '2026-12-09' }));
    const e = evaluateTransition(facts, 'close', '2026-12-01').evaluation;
    expect(e.nextAction).toMatch(/^Move the meeting to Wed 9 Dec 2026/);
  });
});

import { portalView } from '../src/engine/portalView';
describe('the employee portal', () => {
  it('stops showing a meeting once a meeting has been held', () => {
    const facts = bare('UK-ACAS-DG-2015', ev('concern_raised', '2026-11-02'),
      ev('notice_sent', '2026-11-20', { notice: { concern: true, evidence: true, timeAndVenue: true, rightToBeAccompanied: true } }),
      ev('hearing_proposed', '2026-11-20', { meetingOn: '2026-12-10' }),
      ev('hearing_held', '2026-11-27', { by: 'p-hear' }));
    expect(portalView(facts, '2026-12-01').meeting).toBeNull();
  });
});

describe('an override', () => {
  it('excuses the appeal manager it was recorded for, not the next one', () => {
    const f = withEvents(cleanDismissal(), ev('appeal_offered', '2026-11-23'), ev('appeal_lodged', '2026-11-24'));
    const withInvestigator = { ...f, parties: [...f.parties, { id: 'p-off', role: 'appeal_officer' as const, label: 'Manager A', accountId: 'acc-a' }] };
    const ov = { ruleId: 'DG2015-appeal-independent', excused: 'officer:p-off', reason: 'Small firm: nobody else senior enough is available to hear it.', actor: 'x', at: '2026-11-25' };
    const kept = { ...withInvestigator, overrides: [ov] };
    expect(evaluateTransition(kept, 'appeal_decided', asOf).ruleIds).not.toContain('DG2015-appeal-independent');
    const other = { ...kept, parties: [...f.parties, { id: 'p-off2', role: 'appeal_officer' as const, label: 'Manager B', accountId: 'acc-b' }] };
    expect(evaluateTransition(other, 'appeal_decided', asOf).ruleIds).toContain('DG2015-appeal-independent');
  });
});

describe('a grievance meeting held after a lawful request to move it', () => {
  it('blocks the grievance outcome', () => {
    const g: CaseFacts = { caseType: 'grievance', nation: 'england-and-wales', ruleSetId: 'UK-ACAS-DG-2015', parties: [people.employee!], events: [
      ev('grievance_raised', '2026-11-02'),
      ev('hearing_proposed', '2026-11-05', { meetingOn: '2026-11-16' }),
      ev('companion_postponement_requested', '2026-11-10', { meetingOn: '2026-11-16', alternativeOn: '2026-11-18' }),
      ev('companion_postponement_refused', '2026-11-11'),
      ev('grievance_meeting', '2026-11-16'),
    ] };
    const r = evaluateTransition(g, 'grievance_outcome', asOf);
    expect(r.allow).toBe(false);
    expect(r.ruleIds.some((id) => id.endsWith('companion-postpone'))).toBe(true);
  });
});
