// Baseline (b): a JSM-style SLA timer. It knows only "the next step should happen within N working days" and flags
// the matching rule when a recorded clock runs over. It never reads content, people or status facts.

import { workingDaysBetween } from '../src/engine/calendar/workingDays';
import type { CaseFacts, EventKind, IsoDate } from '../src/engine/types';

export const SLA_WORKING_DAYS = 10;

const clocks: { start: EventKind[]; stop: EventKind; ruleId: string }[] = [
  { start: ['notice_sent', 'hearing_proposed'], stop: 'hearing_held', ruleId: 'DG2015-hearing' },
  { start: ['appeal_lodged'], stop: 'appeal_heard', ruleId: 'DG2015-appeal-delay' },
  { start: ['grievance_raised'], stop: 'grievance_meeting', ruleId: 'DG2015-g-meeting' },
];

function firstDated(facts: CaseFacts, kinds: EventKind[]): IsoDate | null {
  const dates = facts.events
    .filter((e) => kinds.includes(e.kind) && e.on && e.happened !== false)
    .map((e) => e.on as IsoDate)
    .sort();
  return dates[0] ?? null;
}

export function slaTimerFlags(facts: CaseFacts, n = SLA_WORKING_DAYS): string[] {
  const flags: string[] = [];
  const lastDated = facts.events.map((e) => e.on).filter((d): d is IsoDate => Boolean(d)).sort().at(-1) ?? null;
  for (const c of clocks) {
    const start = firstDated(facts, c.start);
    if (!start) continue;
    const stop = firstDated(facts, [c.stop]);
    const end = stop ?? lastDated;
    if (end && end > start && workingDaysBetween(start, end, facts.nation) > n) flags.push(c.ruleId);
  }
  return flags;
}
