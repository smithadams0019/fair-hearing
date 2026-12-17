// What the employee sees on the customer portal. It carries procedure dates and rights in plain words, and
// nothing else: no findings, no allegations, no outcome text, no rule verdicts. Kept pure so the
// side-by-side screen and the portal render the same projection.

import { formatDay, s10Window } from './calendar/workingDays';
import { evaluate } from './evaluate';
import { getRuleSet } from './ruleSets';
import type { CaseFacts, IsoDate, StationId, StationState } from './types';

export interface PortalStation {
  id: StationId;
  label: string;
  state: Exclude<StationState, 'missed'> | 'in_progress';
  on: IsoDate | null;
  yourRight: string;
  acknowledgedOn: IsoDate | null;
  canAcknowledge: boolean;
}

export interface PortalView {
  stations: PortalStation[];
  nextLine: string | null;
  meeting: { on: IsoDate; time: string | null; place: string | null; companionWindowEnds: IsoDate; postponementAsked: IsoDate | null } | null;
  caseType: CaseFacts['caseType'];
  nation: CaseFacts['nation'];
}

const plainLabels: Record<StationId, string> = {
  concern: 'A concern was raised',
  fact_finding: 'Looking into the facts',
  written_notice: 'Letter inviting you to a meeting',
  hearing: 'Your meeting',
  decision: 'The decision, in writing',
  appeal_offered: 'Your right to appeal',
  appeal_heard: 'Appeal meeting',
  appeal_outcome: 'Appeal result, in writing',
  grievance_raised: 'You raised a grievance',
  grievance_meeting: 'Your grievance meeting',
  grievance_decision: 'The decision, in writing',
};

/** Steps that produce something the employee receives and can acknowledge. */
const acknowledgeable = new Set<StationId>(['written_notice', 'decision', 'appeal_offered', 'appeal_outcome', 'grievance_decision']);

export function portalView(facts: CaseFacts, asOf: IsoDate): PortalView {
  const e = evaluate(facts, asOf);
  const set = getRuleSet(facts.ruleSetId);
  const acks = new Map<StationId, IsoDate>();
  for (const ev of facts.events) if (ev.kind === 'acknowledged' && ev.station && ev.on) acks.set(ev.station, ev.on);

  const stations: PortalStation[] = e.stations.map((s) => {
    const rule = set.rules.find((r) => r.station === s.id && r.caseTypes.includes(facts.caseType) && r.severity === 'refuse') ??
      set.rules.find((r) => r.station === s.id && r.caseTypes.includes(facts.caseType));
    // A missed step is HR's business; the employee sees it as still in progress.
    const state: PortalStation['state'] = s.state === 'missed' ? 'in_progress' : s.state;
    return {
      id: s.id,
      label: plainLabels[s.id],
      state,
      on: s.state === 'done' ? s.on : null,
      yourRight: rule?.portal ?? '',
      acknowledgedOn: acks.get(s.id) ?? null,
      canAcknowledge: acknowledgeable.has(s.id) && s.state === 'done' && !acks.has(s.id),
    };
  });

  // the meeting still to come: not a proposal that was replaced, and not one whose meeting has since been held
  const superseded = new Set(facts.events.map((ev) => ev.supersedes).filter(Boolean));
  const live = facts.events.filter((ev) => !superseded.has(ev.id) && ev.happened !== false);
  const heldSince = (on: string | null) =>
    live.some((ev) => (ev.kind === 'hearing_held' || ev.kind === 'appeal_heard' || ev.kind === 'grievance_meeting') && ev.on && (!on || ev.on >= on));
  const proposed = [...live].reverse().find((ev) => ev.kind === 'hearing_proposed' && ev.meetingOn && ev.meetingOn >= asOf && !heldSince(ev.on));
  const asked = [...facts.events].reverse().find((ev) => ev.kind === 'companion_postponement_requested' && ev.meetingOn === proposed?.meetingOn);
  const meeting = proposed?.meetingOn
    ? { on: proposed.meetingOn, time: proposed.meetingTime ?? null, place: proposed.meetingPlace ?? null, companionWindowEnds: s10Window(proposed.meetingOn, facts.nation).lastDay, postponementAsked: asked?.alternativeOn ?? null }
    : null;

  let nextLine: string | null = null;
  if (meeting) {
    nextLine = asked?.alternativeOn
      ? `You asked to move your meeting to ${formatDay(asked.alternativeOn)}. Your employer has been told.`
      : `Your meeting is on ${formatDay(meeting.on)}${meeting.time ? ` at ${meeting.time}` : ''}${meeting.place ? `, ${meeting.place}` : ''}. You can bring a colleague or a union representative.`;
  } else {
    const due = stations.find((s) => s.state === 'due' || s.state === 'in_progress');
    if (due) nextLine = `Next: ${due.label.toLowerCase()}. ${due.yourRight}`;
  }
  return { stations, nextLine, meeting, caseType: facts.caseType, nation: facts.nation };
}
