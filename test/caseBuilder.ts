import type { CaseFacts, EventKind, ProcEvent, Party, RuleSetId } from '../src/engine/types';

let seq = 0;

export function ev(kind: EventKind, on: string | null, extra: Partial<ProcEvent> = {}): ProcEvent {
  seq += 1;
  return { id: `e${seq}`, kind, on, source: 'rail', ...extra };
}

export const people: Record<string, Party> = {
  employee: { id: 'p-employee', role: 'subject', label: 'The employee', accountId: 'acc-employee' },
  investigator: { id: 'p-inv', role: 'investigator', label: 'Manager A', accountId: 'acc-a' },
  hearer: { id: 'p-hear', role: 'hearing_officer', label: 'Manager B', accountId: 'acc-b' },
  decider: { id: 'p-dec', role: 'decision_maker', label: 'Manager B', accountId: 'acc-b' },
  appealFresh: { id: 'p-app', role: 'appeal_officer', label: 'Manager C', accountId: 'acc-c' },
};

/** A disciplinary case done by the book up to a dismissal letter with the right of appeal. */
export function cleanDismissal(ruleSetId: RuleSetId = 'UK-ACAS-DG-2015'): CaseFacts {
  return {
    caseType: 'disciplinary',
    nation: 'england-and-wales',
    ruleSetId,
    parties: [people.employee!, people.investigator!, people.hearer!, people.decider!],
    events: [
      ev('concern_raised', '2026-11-02'),
      ev('investigation', '2026-11-05', { by: 'p-inv' }),
      ev('notice_sent', '2026-11-12', { notice: { concern: true, evidence: true, timeAndVenue: true, rightToBeAccompanied: true } }),
      ev('hearing_proposed', '2026-11-12', { meetingOn: '2026-11-19' }),
      ev('hearing_held', '2026-11-19', { by: 'p-hear' }),
      ev('decision_sent', '2026-11-23', { by: 'p-dec', outcome: 'dismissal', decision: { inWriting: true, reasons: true, rightOfAppeal: true } }),
    ],
  };
}

export function withEvents(facts: CaseFacts, ...events: ProcEvent[]): CaseFacts {
  return { ...facts, events: [...facts.events, ...events] };
}

export function without(facts: CaseFacts, kind: EventKind): CaseFacts {
  return { ...facts, events: facts.events.filter((e) => e.kind !== kind) };
}
