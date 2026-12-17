// Is a person free of earlier involvement in the case (Acas Code ¶6, ¶27, ¶32, ¶43)?
// Evidence comes from three places: the case's own roles and recorded steps, Jira activity
// (comments, assignee history, edits), and Teamwork Graph (Confluence pages, teams). The caller
// gathers the external evidence; this module only decides.

import type { CaseFacts, IsoDate, Party, Role } from './types';

export type EvidenceSource = 'case' | 'jira' | 'confluence' | 'team' | 'field' | 'hris' | 'replay';

export interface Involvement {
  source: EvidenceSource;
  /** What the person did, in words that finish "They …": "commented on the investigation". */
  what: string;
  on: IsoDate | null;
  ref?: string;
  url?: string;
  /** fail: decides the check. caution: shown, does not decide it. */
  weight: 'fail' | 'caution';
}

export interface Candidate {
  partyId?: string;
  accountId?: string;
  label: string;
}

export interface IndependenceResult {
  verdict: 'independent' | 'not_independent';
  cautions: Involvement[];
  reasons: Involvement[];
  checkedSources: EvidenceSource[];
}

const roleWords: Partial<Record<Role, string>> = {
  investigator: 'investigated the case',
  hearing_officer: 'heard the disciplinary meeting',
  decision_maker: 'took the original decision',
  line_manager: "is the employee's line manager",
  witness: 'gave evidence as a witness',
  subject: 'is the subject of the case',
  complainant: 'raised the complaint',
  grievance_handler: 'handled the grievance',
};

const stepWords: Record<string, string> = {
  investigation: 'carried out the investigation',
  hearing_held: 'chaired the disciplinary hearing',
  decision_sent: 'took the decision',
  grievance_meeting: 'held the grievance meeting',
  grievance_outcome_sent: 'decided the grievance',
};

function samePerson(p: Party, c: Candidate): boolean {
  if (c.partyId && p.id === c.partyId) return true;
  return Boolean(c.accountId && p.accountId && p.accountId === c.accountId);
}

/** Roles and steps in the case record that disqualify the candidate for `forRole`. */
export function caseInvolvement(facts: CaseFacts, candidate: Candidate, forRole: Role): Involvement[] {
  const out: Involvement[] = [];
  const mine = facts.parties.filter((p) => samePerson(p, candidate));
  const ids = new Set(mine.map((p) => p.id));
  for (const p of mine) {
    if (p.role === forRole || p.role === 'companion' || p.role === 'hr') continue;
    const words = roleWords[p.role];
    if (words) out.push({ source: 'case', what: words, on: null, weight: 'fail' });
  }
  for (const e of facts.events) {
    if (!e.by || !ids.has(e.by) || e.happened === false) continue;
    const words = stepWords[e.kind];
    if (words && !out.some((o) => o.what === words)) {
      out.push({ source: e.source === 'replay' ? 'replay' : 'case', what: words, on: e.on, weight: 'fail', ...(e.quote ? { ref: e.quote } : {}) });
    }
  }
  // A role and the step it implies say the same thing; keep the dated step.
  const implied: Partial<Record<Role, string>> = {
    investigator: stepWords.investigation,
    hearing_officer: stepWords.hearing_held,
    decision_maker: stepWords.decision_sent,
    grievance_handler: stepWords.grievance_meeting,
  };
  return out.filter((o) => !(o.on === null && mine.some((p) => roleWords[p.role] === o.what && implied[p.role] && out.some((x) => x.what === implied[p.role]))));
}

export function independence(
  facts: CaseFacts,
  candidate: Candidate,
  forRole: Role,
  external: Involvement[] = [],
  checkedSources: EvidenceSource[] = ['case'],
): IndependenceResult {
  const all = [...caseInvolvement(facts, candidate, forRole), ...external];
  const reasons = all.filter((i) => i.weight === 'fail');
  const cautions = all.filter((i) => i.weight === 'caution');
  // Dated evidence first, oldest first, so the card reads as a history; bare role labels last.
  reasons.sort((a, b) => (a.on === null ? 1 : 0) - (b.on === null ? 1 : 0) || (a.on ?? '').localeCompare(b.on ?? ''));
  return {
    verdict: reasons.length ? 'not_independent' : 'independent',
    reasons,
    cautions,
    checkedSources: [...new Set<EvidenceSource>(['case', ...checkedSources])],
  };
}
