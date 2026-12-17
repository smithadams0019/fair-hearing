// Cases for local preview and the Playwright screens only (never shipped as content): procedure shapes
// with roles, no names. Real judgments reach the app through src/casebook/.

import type { CaseFacts, ProcEvent } from '../engine/types';

const e = (id: string, kind: ProcEvent['kind'], on: string | null, extra: Partial<ProcEvent> = {}): ProcEvent => ({ id, kind, on, source: 'rail', ...extra });

const parties: CaseFacts['parties'] = [
  { id: 'p-emp', role: 'subject', label: 'The employee' },
  { id: 'p-you', role: 'investigator', label: 'Investigator', accountId: 'acc-you' },
  { id: 'p-b', role: 'hearing_officer', label: 'Manager B' },
];

const upToHearing = (): ProcEvent[] => [
  e('1', 'concern_raised', '2026-10-19'),
  e('2', 'investigation', '2026-10-22', { by: 'p-you' }),
  e('3', 'notice_sent', '2026-10-29', { notice: { concern: true, evidence: true, timeAndVenue: true, rightToBeAccompanied: true } }),
  e('4', 'hearing_proposed', '2026-10-29', { meetingOn: '2026-11-05' }),
  e('5', 'hearing_held', '2026-11-05', { by: 'p-b' }),
];

export const devFixtures: Record<string, () => CaseFacts> = {
  /** Dismissal letter recorded without the right of appeal: Held ¶22. */
  held: () => ({
    caseType: 'disciplinary',
    nation: 'england-and-wales',
    ruleSetId: 'UK-ACAS-DG-2015',
    parties,
    events: [...upToHearing(), e('6', 'decision_sent', '2026-11-10', { by: 'p-b', outcome: 'dismissal', decision: { inWriting: true, reasons: true } })],
  }),
  /** Meeting proposed for a future date: the companion window is live. */
  due: () => ({
    caseType: 'disciplinary',
    nation: 'england-and-wales',
    ruleSetId: 'UK-ACAS-DG-2015',
    parties,
    events: [...upToHearing().slice(0, 3), e('4', 'hearing_proposed', '2026-12-14', { meetingOn: '2026-12-21', meetingTime: '10:00', meetingPlace: 'Meeting room 2, Head Office' })],
  }),
  /** The investigator is named appeal manager: ¶27. */
  appeal: () => ({
    caseType: 'disciplinary',
    nation: 'scotland',
    ruleSetId: 'UK-ACAS-DG-2015',
    parties: [...parties, { id: 'p-app', role: 'appeal_officer', label: 'Investigator', accountId: 'acc-you' }],
    events: [
      ...upToHearing(),
      e('6', 'decision_sent', '2026-11-10', { by: 'p-b', outcome: 'dismissal', decision: { inWriting: true, reasons: true, rightOfAppeal: true } }),
      e('7', 'appeal_lodged', '2026-11-17'),
    ],
  }),
};
