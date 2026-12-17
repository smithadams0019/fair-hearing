// Working-day arithmetic for the three UK calendars.
// ERelA 1999 s.13(6): a working day is not a Saturday, Sunday, Christmas Day, Good Friday
// or a bank holiday "in that part of Great Britain". Bank holidays come from gov.uk/bank-holidays.json,
// bundled at build time (no runtime egress).

import type { IsoDate, Nation } from '../types';
import holidayData from './bankHolidays.json';

type HolidayFile = Record<Nation, { date: string; title: string }[]>;

const holidaysByNation: Record<Nation, Map<string, string>> = (() => {
  const data = holidayData as HolidayFile;
  const out = {} as Record<Nation, Map<string, string>>;
  for (const nation of Object.keys(data) as Nation[]) {
    out[nation] = new Map(data[nation].map((h) => [h.date, h.title]));
  }
  return out;
})();

// 2016–2020 from the archived gov.uk file (web.archive.org, 2020 capture); 2021–2029 from the live file.
export const calendarCoverage = { from: '2016-01-01', to: '2029-12-31' } as const;

const DAY_MS = 86_400_000;

export function toEpochDay(date: IsoDate): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Not an ISO date: ${date}`);
  const ms = Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
  if (Number.isNaN(ms)) throw new Error(`Not an ISO date: ${date}`);
  return Math.round(ms / DAY_MS);
}

export function fromEpochDay(day: number): IsoDate {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

export function addDays(date: IsoDate, n: number): IsoDate {
  return fromEpochDay(toEpochDay(date) + n);
}

/** 0 = Sunday … 6 = Saturday */
export function weekday(date: IsoDate): number {
  return (toEpochDay(date) + 4) % 7; // 1970-01-01 was a Thursday
}

/** Western Easter Sunday (anonymous Gregorian algorithm). */
export function easterSunday(year: number): IsoDate {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function goodFriday(year: number): IsoDate {
  return addDays(easterSunday(year), -2);
}

export interface DayInfo {
  working: boolean;
  reason: 'weekend' | 'christmas_day' | 'good_friday' | 'bank_holiday' | null;
  title?: string;
}

export function describeDay(date: IsoDate, nation: Nation): DayInfo {
  const wd = weekday(date);
  if (wd === 0 || wd === 6) return { working: false, reason: 'weekend' };
  if (date.slice(5) === '12-25') return { working: false, reason: 'christmas_day', title: 'Christmas Day' };
  if (date === goodFriday(Number(date.slice(0, 4)))) return { working: false, reason: 'good_friday', title: 'Good Friday' };
  const title = holidaysByNation[nation].get(date);
  if (title) return { working: false, reason: 'bank_holiday', title };
  return { working: true, reason: null };
}

export function isWorkingDay(date: IsoDate, nation: Nation): boolean {
  return describeDay(date, nation).working;
}

/** The first working day strictly after `date`. */
export function nextWorkingDay(date: IsoDate, nation: Nation): IsoDate {
  let d = addDays(date, 1);
  while (!isWorkingDay(d, nation)) d = addDays(d, 1);
  return d;
}

/** The last working day on or before `date`. */
export function workingDayOnOrBefore(date: IsoDate, nation: Nation): IsoDate {
  let d = date;
  while (!isWorkingDay(d, nation)) d = addDays(d, -1);
  return d;
}

/** The first working day on or after `date`. */
export function workingDayOnOrAfter(date: IsoDate, nation: Nation): IsoDate {
  return isWorkingDay(date, nation) ? date : nextWorkingDay(date, nation);
}

/** Move n working days from `date` (n may be negative). `date` itself is not counted. */
export function addWorkingDays(date: IsoDate, n: number, nation: Nation): IsoDate {
  let d = date;
  let left = Math.abs(n);
  const step = n >= 0 ? 1 : -1;
  while (left > 0) {
    d = addDays(d, step);
    if (isWorkingDay(d, nation)) left -= 1;
  }
  return d;
}

/** Working days in the half-open interval (from, to]. Negative when `to` is before `from`. */
export function workingDaysBetween(from: IsoDate, to: IsoDate, nation: Nation): number {
  const a = toEpochDay(from);
  const b = toEpochDay(to);
  if (a === b) return 0;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  let count = 0;
  for (let day = lo + 1; day <= hi; day += 1) if (isWorkingDay(fromEpochDay(day), nation)) count += 1;
  return a < b ? count : -count;
}

export interface CompanionWindow {
  proposed: IsoDate;
  firstWorkingDay: IsoDate;
  lastDay: IsoDate;
  nation: Nation;
  /** Non-working days skipped inside the window, for the "show the counting" link. */
  skipped: { date: IsoDate; why: string }[];
}

/**
 * ERelA 1999 s.10(5)(b): the alternative time must "fall before the end of the period of five working days
 * beginning with the first working day after the day proposed by the employer".
 */
export function s10Window(proposed: IsoDate, nation: Nation): CompanionWindow {
  const first = nextWorkingDay(proposed, nation);
  const last = addWorkingDays(first, 4, nation);
  const skipped: { date: IsoDate; why: string }[] = [];
  for (let d = addDays(proposed, 1); d <= last; d = addDays(d, 1)) {
    const info = describeDay(d, nation);
    if (!info.working) skipped.push({ date: d, why: info.title ?? (info.reason === 'weekend' ? 'weekend' : 'holiday') });
  }
  return { proposed, firstWorkingDay: first, lastDay: last, nation, skipped };
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Tue 5 Jan 2027" */
export function formatDay(date: IsoDate, withYear = true): string {
  const wd = WEEKDAYS[weekday(date)];
  const day = Number(date.slice(8, 10));
  const mon = MONTHS[Number(date.slice(5, 7)) - 1];
  return withYear ? `${wd} ${day} ${mon} ${date.slice(0, 4)}` : `${wd} ${day} ${mon}`;
}

export const nationLabel: Record<Nation, string> = {
  'england-and-wales': 'England and Wales',
  scotland: 'Scotland',
  'northern-ireland': 'Northern Ireland',
};
