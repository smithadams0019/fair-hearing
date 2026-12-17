import fc from 'fast-check';
import { isWorkingDay, workingDaysBetween, addDays } from '../src/engine/calendar/workingDays';
import { shiftCase } from '../src/engine/dateShift';
import { cleanDismissal, ev } from './caseBuilder';
import type { Nation } from '../src/engine/types';

describe('moving a replayed case onto today', () => {
  it('puts the last step on today when today is a working day', () => {
    const r = shiftCase(cleanDismissal(), '2027-01-05');
    expect(r.anchor).toBe('2027-01-05');
    expect(r.facts.events.find((e) => e.kind === 'decision_sent')?.on).toBe('2027-01-05');
  });

  it('keeps working-day gaps across Christmas in England and Wales', () => {
    const r = shiftCase(cleanDismissal(), '2027-01-05');
    // Hearing was 2 working days before the decision in Nov 2026 (19 → 23 Nov).
    expect(r.facts.events.find((e) => e.kind === 'hearing_held')?.on).toBe('2026-12-31');
  });

  const golden: [string, Nation, string, string, string, string][] = [
    // name, nation, original anchor, original date, today, expected
    ['Scottish 2 January', 'scotland', '2026-11-23', '2026-11-19', '2027-01-05', '2026-12-30'],
    ['E&W over New Year', 'england-and-wales', '2026-11-23', '2026-11-19', '2027-01-05', '2026-12-31'],
    ['today is a Sunday', 'england-and-wales', '2026-11-23', '2026-11-23', '2027-01-10', '2027-01-08'],
    ['today is Boxing Day substitute', 'england-and-wales', '2026-11-23', '2026-11-23', '2026-12-28', '2026-12-24'],
    ['future meeting over Easter E&W', 'england-and-wales', '2026-11-23', '2026-11-26', '2027-03-25', '2027-04-01'],
    ['future meeting over Easter Scotland', 'scotland', '2026-11-23', '2026-11-26', '2027-03-25', '2027-03-31'],
    ['original date on a Saturday', 'england-and-wales', '2026-11-23', '2026-11-21', '2027-02-10', '2027-02-10'],
    ['old 2018 case into 2027', 'england-and-wales', '2018-05-29', '2018-05-25', '2027-06-04', '2027-06-03'],
    ['Scottish August holiday', 'scotland', '2026-11-23', '2026-11-20', '2027-08-03', '2027-07-30'],
    ['St Andrew’s Day', 'scotland', '2026-12-01', '2026-11-27', '2027-06-01', '2027-05-28'],
  ];
  it.each(golden)('%s', (_n, nation, anchor, date, today, expected) => {
    const events =
      date <= anchor
        ? [ev('concern_raised', date), ev('decision_sent', anchor)]
        : [ev('hearing_proposed', anchor, { meetingOn: date })];
    const r = shiftCase({ ...cleanDismissal(), nation, events }, today);
    expect(r.map.get(date)).toBe(expected);
  });

  it('keeps a proposed meeting in the future', () => {
    const f = { ...cleanDismissal(), events: [ev('notice_sent', '2026-11-12'), ev('hearing_proposed', '2026-11-12', { meetingOn: '2026-11-19' })] };
    const r = shiftCase(f, '2027-01-05');
    expect(r.facts.events[1]!.meetingOn! > '2027-01-05').toBe(true);
  });

  it('preserves every working-day gap (property)', () => {
    const nations: Nation[] = ['england-and-wales', 'scotland', 'northern-ireland'];
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2500 }),
        fc.integer({ min: 0, max: 60 }),
        fc.integer({ min: 0, max: 1000 }),
        fc.constantFrom(...nations),
        (startOffset, span, todayOffset, nation) => {
          const a = addDays('2016-02-01', startOffset);
          let anchor = addDays(a, span);
          while (!isWorkingDay(anchor, nation)) anchor = addDays(anchor, 1);
          let first = a;
          while (!isWorkingDay(first, nation)) first = addDays(first, 1);
          if (first > anchor) return;
          const today = addDays('2026-01-05', todayOffset);
          const r = shiftCase({ ...cleanDismissal(), nation, events: [ev('concern_raised', first), ev('decision_sent', anchor)] }, today);
          const [x, y] = [r.facts.events[0]!.on!, r.facts.events[1]!.on!];
          expect(workingDaysBetween(x, y, nation)).toBe(workingDaysBetween(first, anchor, nation));
          expect(isWorkingDay(x, nation) && isWorkingDay(y, nation)).toBe(true);
          expect(y <= today).toBe(true);
        },
      ),
      { numRuns: 1000 },
    );
  });
});
