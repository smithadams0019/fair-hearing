// Day-by-day replay of a published judgment: the rail on each date the tribunal recorded, and the refusal
// Fair Hearing would have given on the day the employer took the step the tribunal later penalised.

import { evaluate, evaluateTransition } from './evaluate';
import { findRule } from './ruleSets';
import type { CaseFacts, Evaluation, IsoDate, ProcEvent, StationId, TransitionTarget } from './types';

export interface ReplayFrame {
  on: IsoDate;
  events: ProcEvent[];
  evaluation: Evaluation;
  refusal: { target: TransitionTarget; ruleIds: string[]; message: string } | null;
}

const targetForStation: Partial<Record<StationId, TransitionTarget>> = {
  written_notice: 'outcome',
  hearing: 'outcome',
  decision: 'outcome',
  appeal_offered: 'outcome',
  appeal_heard: 'appeal_decided',
  appeal_outcome: 'close',
  grievance_raised: 'grievance_outcome',
  grievance_meeting: 'grievance_outcome',
  grievance_decision: 'grievance_outcome',
};

/** Which guarded step a dated event is an attempt at. */
const attemptFor: Partial<Record<ProcEvent['kind'], TransitionTarget>> = {
  decision_sent: 'outcome',
  appeal_heard: 'appeal_decided',
  appeal_outcome_sent: 'close',
  grievance_outcome_sent: 'grievance_outcome',
  hearing_held: 'outcome',
};

export function replayDates(facts: CaseFacts): IsoDate[] {
  return [...new Set(facts.events.map((e) => e.on).filter((d): d is IsoDate => Boolean(d)))].sort();
}

export function replayFrames(facts: CaseFacts): ReplayFrame[] {
  return replayDates(facts).map((on) => {
    const events = facts.events.filter((e) => e.on === on);
    const evaluation = evaluate(facts, on, { mode: 'findings' });
    let refusal: ReplayFrame['refusal'] = null;
    for (const e of events) {
      const target = attemptFor[e.kind];
      if (!target) continue;
      const r = evaluateTransition(facts, target, on, { mode: 'findings' });
      if (!r.allow) {
        refusal = { target, ruleIds: r.ruleIds, message: r.message };
        break;
      }
    }
    return { on, events, evaluation, refusal };
  });
}

export function targetForRule(ruleId: string): TransitionTarget | null {
  const rule = findRule(ruleId);
  return rule ? targetForStation[rule.station] ?? null : null;
}
