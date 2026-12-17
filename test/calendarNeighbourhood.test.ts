import holidays from '../src/engine/calendar/bankHolidays.json';
import { addDays, addWorkingDays, describeDay, isWorkingDay, nextWorkingDay, s10Window, workingDaysBetween } from '../src/engine/calendar/workingDays';
import type { Nation } from '../src/engine/types';

// Around every bank holiday in every nation (±3 days), the three ways of counting must agree with each other
// and with a plain day-by-day count. 2016–2020 come from the archived gov.uk file, 2021–2029 from the live one.
const file = holidays as Record<Nation, { date: string; title: string }[]>;

function slowCount(from: string, to: string, nation: Nation): number {
  let n = 0;
  for (let d = addDays(from, 1); d <= to; d = addDays(d, 1)) if (isWorkingDay(d, nation)) n += 1;
  return n;
}

for (const nation of Object.keys(file) as Nation[]) {
  describe(`${nation}: counting around each bank holiday`, () => {
    for (const h of file[nation]) {
      for (const offset of [-3, -2, -1, 0, 1, 2, 3]) {
        const day = addDays(h.date, offset);
        it(`${h.title} ${offset >= 0 ? '+' : ''}${offset} (${day})`, () => {
          const w = s10Window(day, nation);
          expect(isWorkingDay(w.firstWorkingDay, nation) && isWorkingDay(w.lastDay, nation)).toBe(true);
          expect(slowCount(w.firstWorkingDay, w.lastDay, nation)).toBe(4);
          expect(w.firstWorkingDay).toBe(nextWorkingDay(day, nation));
          const five = addWorkingDays(day, 5, nation);
          expect(workingDaysBetween(day, five, nation)).toBe(5);
          expect(workingDaysBetween(five, day, nation)).toBe(-5);
          expect(describeDay(h.date, nation).working).toBe(false);
        });
      }
    }
  });
}
