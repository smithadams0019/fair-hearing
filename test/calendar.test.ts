import holidays from '../src/engine/calendar/bankHolidays.json';
import {
  addWorkingDays,
  easterSunday,
  formatDay,
  isWorkingDay,
  nextWorkingDay,
  s10Window,
  workingDaysBetween,
} from '../src/engine/calendar/workingDays';
import type { Nation } from '../src/engine/types';

describe('the s.10 companion window, fixtures worked out from the gov.uk bank holiday file', () => {
  const rows: [string, Nation, string, string, string][] = [
    ['E&W Christmas', 'england-and-wales', '2026-12-24', '2026-12-29', '2027-01-05'],
    ['Scotland Christmas', 'scotland', '2026-12-24', '2026-12-29', '2027-01-06'],
    ['Scotland New Year', 'scotland', '2026-12-31', '2027-01-05', '2027-01-11'],
    ['E&W Easter', 'england-and-wales', '2027-03-25', '2027-03-30', '2027-04-05'],
    ['Scotland Easter', 'scotland', '2027-03-25', '2027-03-29', '2027-04-02'],
    ['E&W August', 'england-and-wales', '2027-08-27', '2027-08-31', '2027-09-06'],
    ['Scotland August', 'scotland', '2027-08-27', '2027-08-30', '2027-09-03'],
  ];
  it.each(rows)('%s', (_name, nation, proposed, first, last) => {
    const w = s10Window(proposed, nation);
    expect(w.firstWorkingDay).toBe(first);
    expect(w.lastDay).toBe(last);
  });

  it("counts St Patrick's Day as a holiday in Northern Ireland", () => {
    expect(nextWorkingDay('2027-03-12', 'northern-ireland')).toBe('2027-03-15');
    expect(addWorkingDays('2027-03-15', 4, 'northern-ireland')).toBe('2027-03-22');
  });

  it('lists the skipped days for the counting link', () => {
    const w = s10Window('2026-12-24', 'scotland');
    expect(w.skipped.map((s) => s.date)).toContain('2027-01-04');
  });
});

describe('Easter', () => {
  it.each([
    [2021, '2021-04-04'], [2022, '2022-04-17'], [2023, '2023-04-09'], [2024, '2024-03-31'], [2025, '2025-04-20'],
    [2026, '2026-04-05'], [2027, '2027-03-28'], [2028, '2028-04-16'], [2029, '2029-04-01'],
  ])('%i', (year, date) => expect(easterSunday(year)).toBe(date));
});

describe('every bank holiday is a non-working day, and the days around it behave', () => {
  const file = holidays as Record<Nation, { date: string; title: string }[]>;
  for (const nation of Object.keys(file) as Nation[]) {
    for (const h of file[nation]) {
      it(`${nation} ${h.date} ${h.title}`, () => {
        expect(isWorkingDay(h.date, nation)).toBe(false);
        const next = nextWorkingDay(h.date, nation);
        expect(isWorkingDay(next, nation)).toBe(true);
        expect(next > h.date).toBe(true);
        expect(workingDaysBetween(h.date, next, nation)).toBe(1);
        const back = addWorkingDays(next, -1, nation);
        expect(back < h.date).toBe(true);
        const w = s10Window(h.date, nation);
        expect(workingDaysBetween(w.firstWorkingDay, w.lastDay, nation)).toBe(4);
      });
    }
  }
});

describe('formatting', () => {
  it('reads like a letter', () => {
    expect(formatDay('2027-01-05')).toBe('Tue 5 Jan 2027');
    expect(formatDay('2027-01-05', false)).toBe('Tue 5 Jan');
  });
  it('rejects nonsense', () => {
    expect(() => formatDay('5/1/2027')).toThrow();
  });
});
