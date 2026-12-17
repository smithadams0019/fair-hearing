// Shared vocabulary for the procedure engine. The engine is pure: no network, no clock, no storage.

export type IsoDate = string; // YYYY-MM-DD

export type Nation = 'england-and-wales' | 'scotland' | 'northern-ireland';

export type CaseType = 'disciplinary' | 'grievance';

export type RuleSetId = 'UK-ACAS-DG-2015' | 'UK-ACAS-DG-2026-DRAFT';

export type Role =
  | 'subject'
  | 'complainant'
  | 'investigator'
  | 'hearing_officer'
  | 'decision_maker'
  | 'appeal_officer'
  | 'grievance_handler'
  | 'line_manager'
  | 'companion'
  | 'witness'
  | 'hr';

export type EventKind =
  | 'concern_raised'
  | 'investigation'
  | 'notice_sent'
  | 'hearing_proposed'
  | 'companion_postponement_requested'
  | 'companion_postponement_refused'
  | 'hearing_held'
  | 'employee_absent'
  | 'decision_sent'
  | 'appeal_offered'
  | 'appeal_lodged'
  | 'appeal_heard'
  | 'appeal_outcome_sent'
  | 'grievance_raised'
  | 'grievance_meeting'
  | 'grievance_outcome_sent'
  | 'acknowledged';

export type Outcome = 'dismissal' | 'final_warning' | 'warning' | 'no_action' | 'grievance_upheld' | 'grievance_rejected';

export type EventSource = 'rail' | 'portal' | 'comment' | 'replay' | 'rovo' | 'mcp' | 'automation';

export interface NoticeContent {
  /** The concern and its possible consequences are set out (¶9). */
  concern?: boolean;
  /** Copies of the written evidence are enclosed (¶9). */
  evidence?: boolean;
  /** Time and venue of the meeting (¶10). */
  timeAndVenue?: boolean;
  /** The right to be accompanied (¶10). */
  rightToBeAccompanied?: boolean;
}

export interface DecisionContent {
  inWriting?: boolean;
  /** Reasons for dismissal (¶22). */
  reasons?: boolean;
  /** The right of appeal is stated (¶22 / ¶40). */
  rightOfAppeal?: boolean;
}

export interface ProcEvent {
  id: string;
  kind: EventKind;
  /** null when the source states the fact but gives no date (e.g. "no appeal was offered"). */
  on: IsoDate | null;
  /** For status facts: did it happen? Defaults to true. */
  happened?: boolean;
  /** Who performed the step, by party id. */
  by?: string;
  /** Meeting proposed for this date (hearing_proposed, companion_postponement_requested). */
  meetingOn?: IsoDate;
  /** Time and place of the proposed meeting, as HR wrote them in the letter (shown to the employee). */
  meetingTime?: string;
  meetingPlace?: string;
  /** Alternative date the worker proposed (companion_postponement_requested). */
  alternativeOn?: IsoDate;
  notice?: NoticeContent;
  decision?: DecisionContent;
  outcome?: Outcome;
  /**
   * A notice the facts describe only by its content ("she was not told she could bring a companion") without saying
   * a written notice was sent. It counts for the content rules, never as the written notice itself.
   */
  contentOnly?: boolean;
  /** For acknowledgements from the portal: which step the employee acknowledged. */
  station?: StationId;
  /** Free text from the employee or HR (e.g. the companion's name, the question asked). */
  note?: string;
  source: EventSource;
  quote?: string;
  recordedBy?: string;
  /** Superseded events are kept but ignored. */
  supersedes?: string;
}

export interface Party {
  id: string;
  role: Role;
  /** Atlassian account id when the party is a site user; role-only placeholders have none. */
  accountId?: string;
  label: string;
}

export interface Override {
  ruleId: string;
  /** What was excused: "officer:<party id>" for the appeal manager, else the breach as it stood. Older overrides have none. */
  excused?: string;
  reason: string;
  actor: string;
  at: IsoDate;
}

export interface CaseFacts {
  caseType: CaseType;
  nation: Nation;
  ruleSetId: RuleSetId;
  events: ProcEvent[];
  parties: Party[];
  overrides?: Override[];
  /** The Code does not apply to redundancy dismissals (¶1). */
  redundancy?: boolean;
  /** Collective grievances are outside the Code (¶47). */
  collective?: boolean;
  /** Gross misconduct does not remove the need for a fair process (¶23). */
  grossMisconduct?: boolean;
  /** Employer policy targets in working days, never shown as law. */
  policy?: { hearingWithinWorkingDays?: number; appealWithinWorkingDays?: number };
}

export type Strength = 'must' | 'should' | 'where_possible';

export type RuleKind = 'precondition' | 'content' | 'independence' | 'companion' | 'timing';

export interface Citation {
  instrument: string;
  para: string;
  quote: string;
  url: string;
}

export interface Rule {
  id: string;
  station: StationId;
  caseTypes: CaseType[];
  kind: RuleKind;
  strength: Strength;
  /** refuse: blocks a guarded transition until met or overridden. warn: shown, never blocks. */
  severity: 'refuse' | 'warn';
  upliftRelevant: boolean;
  citation: Citation;
  /** Plain words for HR: what to do. */
  next: string;
  /** Refusal text shown by Jira (kept under 300 characters). */
  refuse: string;
  /** Plain words for the employee portal. */
  portal: string;
  /** Rule ids in another rule set that carry the same duty. */
  sameAs?: Partial<Record<RuleSetId, string>>;
}

export interface RuleSet {
  ruleSetId: RuleSetId;
  version: string;
  status: 'in_force' | 'consultation_draft';
  instrument: string;
  effectiveFrom: IsoDate | null;
  source: string;
  stationParas: Partial<Record<StationId, string>>;
  rules: Rule[];
}

export type StationId =
  | 'concern'
  | 'fact_finding'
  | 'written_notice'
  | 'hearing'
  | 'decision'
  | 'appeal_offered'
  | 'appeal_heard'
  | 'appeal_outcome'
  | 'grievance_raised'
  | 'grievance_meeting'
  | 'grievance_decision';

/** unrecorded: a later step is on the record but this one isn't, and no rule refuses because of it. */
export type StationState = 'done' | 'due' | 'missed' | 'not_applicable' | 'waiting' | 'unrecorded';

export interface Station {
  id: StationId;
  label: string;
  para: string;
  state: StationState;
  on: IsoDate | null;
  /** For a due station: working days elapsed since the previous step. */
  elapsedWorkingDays?: number;
  note?: string;
  heldBy?: string[];
}

export type Verdict = 'met' | 'breached' | 'silent' | 'not_applicable' | 'overridden';

export interface RuleResult {
  ruleId: string;
  verdict: Verdict;
  reason: string;
  on: IsoDate | null;
}

export interface Evaluation {
  asOf: IsoDate;
  ruleSetId: RuleSetId;
  applies: boolean;
  notApplicableReason?: string;
  stations: Station[];
  results: RuleResult[];
  breaches: RuleResult[];
  nextAction: string | null;
  nextDate: IsoDate | null;
  status: 'on_track' | 'held' | 'breached' | 'closed' | 'not_applicable';
  statusLabel: string;
}

export type TransitionTarget = 'outcome' | 'dismissal' | 'appeal_decided' | 'grievance_outcome' | 'close';

export type TransitionResult =
  | { allow: true; ruleIds: []; message: null }
  | { allow: false; ruleIds: string[]; message: string };
