// Every sentence a person reads in the main view. Plain English; paragraph numbers live in the "Why?" panel.

import { workingDaysBetween } from '../engine/calendar/workingDays';
import type { Nation, RuleResult, Station, StationId, StationState } from '../engine/types';

export const stepLabel: Record<StationId, string> = {
  concern: 'Concern raised',
  fact_finding: 'Facts gathered',
  written_notice: 'Invitation sent in writing',
  hearing: 'Meeting held',
  decision: 'Decision sent in writing',
  appeal_offered: 'Right of appeal given',
  appeal_heard: 'Appeal heard by someone new',
  appeal_outcome: 'Appeal result sent',
  grievance_raised: 'Grievance received',
  grievance_meeting: 'Grievance meeting held',
  grievance_decision: 'Decision sent in writing',
};

/** Two-word labels for the fair-process track. */
export const shortLabel: Record<StationId, string> = {
  concern: 'Concern',
  fact_finding: 'Facts',
  written_notice: 'Invitation',
  hearing: 'Meeting',
  decision: 'Decision',
  appeal_offered: 'Appeal right',
  appeal_heard: 'Appeal',
  appeal_outcome: 'Result',
  grievance_raised: 'Grievance',
  grievance_meeting: 'Meeting',
  grievance_decision: 'Decision',
};

/** What doing the next step means, for "Next: …" lines. */
export const nextWords: Record<StationId, string> = {
  concern: 'record the concern',
  fact_finding: 'gather the facts',
  written_notice: 'send the invitation in writing',
  hearing: 'hold the meeting',
  decision: 'send the decision in writing',
  appeal_offered: 'give the right of appeal',
  appeal_heard: 'hear the appeal',
  appeal_outcome: 'send the appeal result',
  grievance_raised: 'receive the grievance',
  grievance_meeting: 'hold the grievance meeting',
  grievance_decision: 'send the decision in writing',
};

export const stateWord: Record<StationState, string> = {
  done: 'Done',
  due: 'Next',
  missed: 'Blocked',
  not_applicable: 'Not needed',
  waiting: 'Later',
  unrecorded: 'Not recorded',
};

/** Which button records each step. */
export const recordLabel: Record<StationId, string> = {
  concern: 'Record the concern',
  fact_finding: 'Record the fact-finding',
  written_notice: 'Record the invitation',
  hearing: 'Record the meeting',
  decision: 'Record the decision letter',
  appeal_offered: 'Record the right of appeal',
  appeal_heard: 'Record the appeal',
  appeal_outcome: 'Record the appeal result',
  grievance_raised: 'Record the grievance',
  grievance_meeting: 'Record the meeting',
  grievance_decision: 'Record the decision letter',
};

export interface Problem {
  /** What is wrong, in one sentence. */
  problem: string;
  /** What fixes it, in one sentence. */
  fix: string;
}

const problems: Record<string, Problem> = {
  'written-notice': { problem: "There's no written invitation on record.", fix: 'Invite the employee to a meeting in writing, then record it here.' },
  'right-accompanied': {
    problem: "The invitation doesn't say they can bring someone with them.",
    fix: 'Tell them in writing they can bring a colleague or a union rep, then record the new letter.',
  },
  hearing: { problem: "No meeting has been held yet, so there can't be a decision.", fix: 'Hold a meeting so the employee can give their side, then record it.' },
  'companion-postpone': {
    problem: 'The employee asked to move the meeting so their companion could come, and it went ahead anyway.',
    fix: 'Rearrange the meeting for the time they asked for.',
  },
  'decision-writing': { problem: "The decision hasn't been sent in writing.", fix: 'Send the decision as a letter, then record it.' },
  'dismissal-appeal': {
    problem: "The dismissal letter doesn't tell the employee they can appeal.",
    fix: 'Send a letter giving the reasons and how to appeal, then record it.',
  },
  'appeal-any': { problem: "The warning letter doesn't tell the employee they can appeal.", fix: 'Tell them in writing how to appeal, then record it.' },
  'appeal-independent': { problem: 'The appeal manager was involved earlier in this case.', fix: "Search below for someone who hasn't been involved." },
  'g-appeal-independent': { problem: 'The appeal manager was involved earlier in this grievance.', fix: "Search below for someone who hasn't been involved." },
  'appeal-result': { problem: "The appeal result hasn't been sent in writing.", fix: 'Send the result as a letter, then record it.' },
  'g-appeal-result': { problem: "The appeal result hasn't been sent in writing.", fix: 'Send the result as a letter, then record it.' },
  'g-handler': { problem: 'The grievance is being handled by the person it is about.', fix: 'Give it to a manager it is not about.' },
  'g-meeting': { problem: 'No grievance meeting has been held yet.', fix: 'Meet the employee to hear the grievance, then record it.' },
  'g-decision': { problem: "The grievance decision hasn't been sent in writing with how to appeal.", fix: 'Send the decision as a letter that explains how to appeal.' },
};

export function problemFor(result: RuleResult): Problem {
  const suffix = result.ruleId.slice(result.ruleId.indexOf('-') + 1);
  if (suffix.endsWith('appeal-independent') && result.reason) {
    return { problem: `${result.reason.replace(/\.$/, '')}, so they shouldn't hear the appeal.`, fix: "Search below for someone who hasn't been involved." };
  }
  if (suffix === 'decision-writing' && result.reason && /before the meeting/.test(result.reason)) {
    return { problem: result.reason, fix: 'Decide after the meeting, send the decision again in writing, then record it.' };
  }
  return problems[suffix] ?? { problem: result.reason, fix: 'Record the missing step.' };
}

/** Plain words for the Code's warnings: things it asks for that don't stop the case. */
const warnings: Record<string, string> = {
  'separate-investigator': 'The same person investigated and ran the meeting. The Code asks for different people where practicable.',
  evidence: "The invitation didn't include the written evidence.",
  investigate: 'No fact-finding is on record.',
  'appeal-delay': 'The appeal is still waiting to be heard.',
  'companion-longer': 'A longer postponement was refused in a case that could end in dismissal.',
};

export function warningFor(ruleId: string): string {
  return warnings[ruleId.slice(ruleId.indexOf('-') + 1)] ?? '';
}

/**
 * Time to prepare is a judgment the Code leaves to people (paragraph 11), so the app states the gap and judges nothing.
 */
export function prepNote(stations: Station[], nation: Nation): string | null {
  const notice = stations.find((s) => s.id === 'written_notice')?.on;
  const meeting = stations.find((s) => s.id === 'hearing')?.on;
  if (!notice || !meeting || meeting < notice) return null;
  const n = workingDaysBetween(notice, meeting, nation);
  return `${n} working day${n === 1 ? '' : 's'} after the invitation`;
}
