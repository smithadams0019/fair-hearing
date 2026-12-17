// The procedure engine. Takes the facts of one case and a date, returns the rail, every rule verdict,
// the next action and whether a guarded step is held. Pure and deterministic: same input, same output.

import { formatDay, s10Window, workingDaysBetween } from './calendar/workingDays';
import type { Involvement } from './independence';
import { Facts, judge } from './judgeRule';
import { getRuleSet } from './ruleSets';
import type {
  CaseFacts,
  Evaluation,
  EventKind,
  IsoDate,
  ProcEvent,
  Rule,
  RuleResult,
  RuleSet,
  Station,
  StationId,
  StationState,
  TransitionResult,
  TransitionTarget,
} from './types';

export interface EvaluateOptions {
  /**
   * record: the app keeps the record, so a step that isn't recorded hasn't happened.
   * findings: inputs are a tribunal's findings of fact; a step the facts don't mention is "silent", not missed.
   */
  mode?: 'record' | 'findings';
  /** Involvement evidence for the appeal officer gathered outside the case record (Jira, Confluence, teams). */
  appealOfficerEvidence?: Involvement[];
  /** The case is being moved to an outcome on this day: steps due before any decision are judged as if it were taken now. */
  decidingOn?: IsoDate;
  /** The case is being closed: an appeal that was lodged must have been heard and its result sent. */
  closing?: boolean;
}

const disciplinaryStations: StationId[] = [
  'concern',
  'fact_finding',
  'written_notice',
  'hearing',
  'decision',
  'appeal_offered',
  'appeal_heard',
  'appeal_outcome',
];
const grievanceStations: StationId[] = [
  'grievance_raised',
  'grievance_meeting',
  'grievance_decision',
  'appeal_offered',
  'appeal_heard',
  'appeal_outcome',
];

export const stationLabels: Record<StationId, string> = {
  concern: 'Concern raised',
  fact_finding: 'Fact-finding',
  written_notice: 'Written notice',
  hearing: 'Hearing',
  decision: 'Decision in writing',
  appeal_offered: 'Appeal offered',
  appeal_heard: 'Appeal heard',
  appeal_outcome: 'Appeal outcome',
  grievance_raised: 'Grievance raised',
  grievance_meeting: 'Grievance meeting',
  grievance_decision: 'Decision in writing',
};

/** Events that count on `asOf`: not superseded, dated on or before it, or undated status facts. */
export function liveEvents(facts: CaseFacts, asOf: IsoDate): ProcEvent[] {
  const superseded = new Set(facts.events.filter((e) => e.supersedes).map((e) => e.supersedes as string));
  return facts.events
    .filter((e) => !superseded.has(e.id) && (e.on === null || e.on <= asOf))
    .slice()
    .sort((a, b) => (a.on ?? '9999').localeCompare(b.on ?? '9999'));
}

/** What a breach is about, for matching it to an override: the appeal manager by party, anything else by its wording. */
export function excusedKey(facts: CaseFacts, r: RuleResult): string {
  if (/appeal-independent$/.test(r.ruleId)) {
    const officer = facts.parties.find((p) => p.role === 'appeal_officer');
    if (officer) return `officer:${officer.id}`;
  }
  return r.reason;
}

function overridden(facts: CaseFacts, r: RuleResult): RuleResult {
  // an override excuses the breach it was recorded for, not every later breach of the same rule
  const o = facts.overrides?.find((x) => x.ruleId === r.ruleId && x.reason.trim().length >= 40 && (!x.excused || x.excused === excusedKey(facts, r)));
  return o && r.verdict === 'breached' ? { ...r, verdict: 'overridden', reason: `${r.reason} Override recorded: ${o.reason}` } : r;
}

const stationEvent: Partial<Record<StationId, EventKind[]>> = {
  concern: ['concern_raised'],
  fact_finding: ['investigation'],
  written_notice: ['notice_sent'],
  hearing: ['hearing_held'],
  decision: ['decision_sent'],
  appeal_offered: ['appeal_offered', 'appeal_lodged'],
  appeal_heard: ['appeal_heard'],
  appeal_outcome: ['appeal_outcome_sent'],
  grievance_raised: ['grievance_raised'],
  grievance_meeting: ['grievance_meeting'],
  grievance_decision: ['grievance_outcome_sent'],
};

export function evaluate(facts: CaseFacts, asOf: IsoDate, opts: EvaluateOptions = {}): Evaluation {
  const mode = opts.mode ?? 'record';
  const ruleSet: RuleSet = getRuleSet(facts.ruleSetId);
  const events = liveEvents(facts, asOf);
  const f = new Facts(events, mode);
  const stationIds = facts.caseType === 'disciplinary' ? disciplinaryStations : grievanceStations;

  if (facts.redundancy || facts.collective) {
    const why = facts.redundancy
      ? "The Code doesn't apply to redundancy dismissals (¶1)."
      : "The Code doesn't apply to collective grievances (¶47).";
    return {
      asOf,
      ruleSetId: facts.ruleSetId,
      applies: false,
      notApplicableReason: why,
      stations: stationIds.map((id) => ({ id, label: stationLabels[id], para: ruleSet.stationParas[id] ?? '', state: 'not_applicable', on: null, note: why })),
      results: [],
      breaches: [],
      nextAction: null,
      nextDate: null,
      status: 'not_applicable',
      statusLabel: 'Code not applicable',
    };
  }

  const rules = ruleSet.rules.filter((r) => r.caseTypes.includes(facts.caseType));
  const asAt: CaseFacts = { ...facts, events };
  const results = rules.map((r) => overridden(facts, judge(r, asAt, f, { ...opts, mode })));
  const byId = new Map(results.map((r) => [r.ruleId, r]));
  const breaches = results.filter((r) => r.verdict === 'breached');

  const outcome = f.last('decision_sent')?.outcome ?? f.last('grievance_outcome_sent')?.outcome;
  const noAppealPossible = outcome === 'no_action' || outcome === 'grievance_upheld';
  const appealLodged = Boolean(f.first('appeal_lodged') || f.first('appeal_heard'));

  const stationEventOf = (id: StationId) => (stationEvent[id] ?? []).map((k) => f.last(k)).find((e) => Boolean(e) && !e?.contentOnly);
  const lastDoneIndex = stationIds.reduce((acc, id, i) => (stationEventOf(id) ? i : acc), -1);
  const stations: Station[] = [];
  let dueFound = false;
  let prevOn: IsoDate | null = null;
  for (const [index, id] of stationIds.entries()) {
    const ev = stationEventOf(id);
    const stationRules = rules.filter((r) => r.station === id);
    const missed = stationRules
      .map((r) => byId.get(r.id))
      .filter((r): r is RuleResult => Boolean(r && r.verdict === 'breached' && rules.find((x) => x.id === r.ruleId)?.severity === 'refuse'));
    let state: StationState;
    let note: string | undefined;
    if (noAppealPossible && id.startsWith('appeal')) {
      state = 'not_applicable';
      note = 'No formal action was taken, so there is nothing to appeal.';
    } else if ((id === 'appeal_heard' || id === 'appeal_outcome') && !appealLodged && ev === undefined) {
      state = 'waiting';
      note = 'Only if the employee appeals.';
    } else if (missed.length) {
      state = 'missed';
      note = missed[0]?.reason;
      // A refused step that hasn't happened yet is still the one to deal with next.
      if (!ev) dueFound = true;
    } else if (ev) {
      state = 'done';
    } else if (index < lastDoneIndex) {
      state = 'unrecorded';
      note = 'Not on the record. A later step is.';
    } else if (!dueFound) {
      state = 'due';
      dueFound = true;
    } else {
      state = 'waiting';
    }
    const station: Station = {
      id,
      label: stationLabels[id],
      para: ruleSet.stationParas[id] ?? '',
      state,
      on: ev?.on ?? null,
      ...(note ? { note } : {}),
    };
    if (state === 'missed') station.heldBy = missed.map((m) => m.ruleId);
    if (state === 'due' && prevOn) station.elapsedWorkingDays = Math.max(0, workingDaysBetween(prevOn, asOf, facts.nation));
    stations.push(station);
    if (ev?.on) prevOn = ev.on;
  }

  // Next action: the first refusing breach, else the first due station.
  const refusing = breaches.filter((b) => rules.find((r) => r.id === b.ruleId)?.severity === 'refuse');
  const firstHeld = refusing[0];
  const due = stations.find((s) => s.state === 'due');
  let nextAction: string | null = null;
  let nextDate: IsoDate | null = null;
  if (firstHeld) {
    const rule = rules.find((r) => r.id === firstHeld.ruleId) as Rule;
    nextAction = `${rule.next.replace(/\.$/, '')} (${citeShort(rule)}).`;
  } else if (due) {
    const rule = rules.find((r) => r.station === due.id && r.severity === 'refuse') ?? rules.find((r) => r.station === due.id);
    nextAction = rule ? `${rule.next.replace(/\.$/, '')} (${citeShort(rule)}).` : stationLabels[due.id];
    const proposed = f.last('hearing_proposed');
    if ((due.id === 'hearing' || due.id === 'grievance_meeting' || due.id === 'appeal_heard') && proposed?.meetingOn && proposed.meetingOn >= asOf) {
      nextDate = proposed.meetingOn;
      nextAction = `Hold the meeting on ${formatDay(proposed.meetingOn)}. ${nextAction}`;
    }
    const req = f.last('companion_postponement_requested');
    if (req?.alternativeOn && req.alternativeOn >= asOf && (due.id === 'hearing' || due.id === 'grievance_meeting' || due.id === 'appeal_heard')) {
      nextDate = req.alternativeOn;
      // inside the s.10 window the employer must move the meeting: say so, rather than the date it was first set for
      if (req.meetingOn && req.alternativeOn <= s10Window(req.meetingOn, facts.nation).lastDay) {
        const base = rule ? `${rule.next.replace(/\.$/, '')} (${citeShort(rule)}).` : stationLabels[due.id];
        nextAction = `Move the meeting to ${formatDay(req.alternativeOn)}, the time the employee proposed (ERelA s.10). ${base}`;
      }
    }
  }

  const lastStation = stations[stations.length - 1];
  const closed =
    lastStation?.state === 'done' ||
    (noAppealPossible && stations.some((s) => s.id === 'decision' || s.id === 'grievance_decision'));
  const status: Evaluation['status'] = firstHeld ? 'held' : closed ? 'closed' : 'on_track';
  const statusLabel = firstHeld
    ? `Held ${citeShort(rules.find((r) => r.id === firstHeld.ruleId) as Rule)}`
    : closed
      ? 'Closed'
      : nextDate
        ? `Next: ${formatDay(nextDate, false)}`
        : 'On track';

  return { asOf, ruleSetId: facts.ruleSetId, applies: true, stations, results, breaches, nextAction, nextDate, status, statusLabel };
}

export function citeShort(rule: Rule): string {
  return rule.citation.para.startsWith('s.') ? `ERelA ${rule.citation.para}` : `¶${rule.citation.para}`;
}

/** Rules each guarded transition checks. */
const transitionStations: Record<TransitionTarget, StationId[]> = {
  outcome: ['written_notice', 'hearing', 'decision', 'appeal_offered'],
  dismissal: ['written_notice', 'hearing', 'decision', 'appeal_offered'],
  appeal_decided: ['appeal_heard'],
  // 'hearing' carries the companion-postponement rule, which applies to grievance meetings too
  grievance_outcome: ['grievance_raised', 'grievance_meeting', 'grievance_decision', 'hearing'],
  // closing re-checks the outcome steps too; with no decision on record they don't apply, so a case closed with no action still closes
  close: ['written_notice', 'hearing', 'decision', 'appeal_offered', 'grievance_raised', 'grievance_meeting', 'grievance_decision', 'appeal_outcome', 'appeal_heard'],
};

/**
 * The single check every surface calls: the Jira validator, the Rovo action, the MCP tool and Automation.
 * Refuses when a refusing rule tied to the transition is breached and not overridden.
 */
export function evaluateTransition(
  facts: CaseFacts,
  target: TransitionTarget,
  asOf: IsoDate,
  opts: EvaluateOptions = {},
): TransitionResult & { evaluation: Evaluation } {
  // a status named for an outcome means the outcome of whatever kind of case this is: a grievance gets the grievance checks
  if (facts.caseType === 'grievance' && (target === 'outcome' || target === 'dismissal')) target = 'grievance_outcome';
  else if (facts.caseType !== 'grievance' && target === 'grievance_outcome') target = 'outcome';
  // moving to an outcome is the decision: notice and meeting must already be on record
  const deciding = target === 'outcome' || target === 'dismissal' || target === 'grievance_outcome' ? { decidingOn: asOf } : target === 'close' ? { closing: true } : {};
  const evaluation = evaluate(facts, asOf, { mode: 'record', ...deciding, ...opts });
  if (!evaluation.applies) return { allow: true, ruleIds: [], message: null, evaluation };
  const ruleSet = getRuleSet(facts.ruleSetId);
  const stationsChecked = new Set(transitionStations[target]);
  const blocking = evaluation.breaches.filter((b) => {
    const rule = ruleSet.rules.find((r) => r.id === b.ruleId);
    return rule && rule.severity === 'refuse' && stationsChecked.has(rule.station);
  });
  if (!blocking.length) return { allow: true, ruleIds: [], message: null, evaluation };
  const first = blocking[0] as RuleResult;
  const rule = ruleSet.rules.find((r) => r.id === first.ruleId) as Rule;
  return { allow: false, ruleIds: blocking.map((b) => b.ruleId), message: refusalMessage(rule, first), evaluation };
}

/** Jira shows validator messages of about 300 characters; keep the paragraph and the person. */
export function refusalMessage(rule: Rule, r: RuleResult): string {
  let message = rule.refuse;
  if (/decision-writing$/.test(rule.id) && r.reason && /before the meeting/.test(r.reason)) {
    message = `Fair Hearing: ${r.reason} ${citeLong(rule)}: decide after the meeting and send the decision again, then record it.`;
  }
  if (rule.kind === 'independence' && r.reason) {
    message = `Fair Hearing: ${r.reason} ${citeLong(rule)} asks for a manager not previously involved. Choose another appeal manager or record why that isn't possible.`;
  }
  return message.length <= 300 ? message : `${message.slice(0, 297)}...`;
}

function citeLong(rule: Rule): string {
  return rule.citation.para.startsWith('s.') ? `ERelA 1999 ${rule.citation.para}` : `Acas Code ¶${rule.citation.para}`;
}
