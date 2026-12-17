// Moves a replayed case onto today's calendar so a live case doesn't read "2,190 days late".
// The last recorded step lands on the last working day on or before today; every other date keeps its
// working-day distance from that step on the case's own nation's calendar. Dates after the last step
// (a proposed meeting, a requested new time) stay in the future by the same number of working days.

import { addWorkingDays, workingDayOnOrAfter, workingDayOnOrBefore, workingDaysBetween } from './calendar/workingDays';
import type { CaseFacts, IsoDate, Nation, ProcEvent } from './types';

export interface ShiftResult {
  facts: CaseFacts;
  /** Original date → shifted date, for the "dates shifted" note and for tests. */
  map: Map<IsoDate, IsoDate>;
  originalAnchor: IsoDate;
  anchor: IsoDate;
}

export function lastEventDate(events: ProcEvent[]): IsoDate | null {
  let last: IsoDate | null = null;
  for (const e of events) if (e.on && (last === null || e.on > last)) last = e.on;
  return last;
}

export function shiftDate(date: IsoDate, originalAnchor: IsoDate, anchor: IsoDate, nation: Nation): IsoDate {
  const from = workingDayOnOrBefore(originalAnchor, nation);
  // A step dated on a weekend or holiday counts from the next working day.
  const snapped = workingDayOnOrAfter(date, nation);
  const gap = date < from ? -workingDaysBetween(snapped, from, nation) : workingDaysBetween(from, snapped, nation);
  return addWorkingDays(anchor, gap, nation);
}

export function shiftCase(facts: CaseFacts, today: IsoDate): ShiftResult {
  const originalAnchor = lastEventDate(facts.events);
  const anchor = workingDayOnOrBefore(today, facts.nation);
  const map = new Map<IsoDate, IsoDate>();
  if (!originalAnchor) return { facts, map, originalAnchor: today, anchor };
  const move = (d: IsoDate | undefined | null): IsoDate | undefined => {
    if (!d) return undefined;
    const cached = map.get(d);
    if (cached) return cached;
    const shifted = shiftDate(d, originalAnchor, anchor, facts.nation);
    map.set(d, shifted);
    return shifted;
  };
  const events = facts.events.map((e) => {
    const out: ProcEvent = { ...e, on: e.on ? (move(e.on) as IsoDate) : null };
    const meeting = move(e.meetingOn);
    const alternative = move(e.alternativeOn);
    if (meeting) out.meetingOn = meeting;
    if (alternative) out.alternativeOn = alternative;
    return out;
  });
  const overrides = facts.overrides?.map((o) => ({ ...o, at: move(o.at) as IsoDate }));
  return { facts: { ...facts, events, ...(overrides ? { overrides } : {}) }, map, originalAnchor, anchor };
}
