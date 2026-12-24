/** Support hours, holidays and the times that can be booked for a call. All of it in the time zone of the settings. */
const DAY = 86_400_000;
const MINUTE = 60_000;

export type Hours = Record<string, { from: string; to: string }>;
export interface Timetable { timezone: string; hours: Hours; holidays: { date: string; name?: string }[] }
export interface CallRules extends Timetable { slotMinutes: number; bookAheadDays: number; noticeMinutes: number }
export interface Slot { startsAt: Date; endsAt: Date }

export const isTimezone = (tz: string) => { try { return Boolean(new Intl.DateTimeFormat('en-CA', { timeZone: tz })); } catch { return false; } };

/** What a clock on the wall there shows. */
export function wallClock(at: Date, timezone: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(at).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** The moment at which the wall clock there shows this day and time. Twice, for days on which the clocks change. */
export function moment(day: string, time: string, timezone: string): Date {
  const wanted = Date.parse(`${day}T${time}:00Z`);
  let t = wanted;
  for (let i = 0; i < 2; i++) {
    const w = wallClock(new Date(t), timezone);
    t += wanted - Date.parse(`${w.day}T${w.time}:00Z`);
  }
  return new Date(t);
}

export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
/** 1 is Monday, 7 is Sunday. */
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay() || 7;

function openingOn(day: string, t: Timetable) {
  const h = t.hours[weekday(day)];
  if (!h || t.holidays.some((x) => x.date === day)) return null;
  return { from: moment(day, h.from, t.timezone), to: moment(day, h.to, t.timezone) };
}

export function isOpen(t: Timetable, now = new Date()) {
  const o = openingOn(wallClock(now, t.timezone).day, t);
  return Boolean(o && o.from <= now && now < o.to);
}

/** The next time support opens; null when no day of the coming two months is open. */
export function opensAt(t: Timetable, now = new Date()): Date | null {
  const today = wallClock(now, t.timezone).day;
  for (let i = 0; i <= 60; i++) {
    const o = openingOn(addDays(today, i), t);
    if (o && o.from > now) return o.from;
  }
  return null;
}

/** Every time a call could start, whether taken or not. `notice` in minutes; staff may move a call at short notice. */
export function possibleSlots(t: CallRules, now = new Date(), notice = t.noticeMinutes): Slot[] {
  const today = wallClock(now, t.timezone).day;
  const earliest = now.getTime() + notice * MINUTE;
  const out: Slot[] = [];
  for (let i = 0; i <= t.bookAheadDays; i++) {
    const o = openingOn(addDays(today, i), t);
    if (!o) continue;
    for (let at = o.from.getTime(); at + t.slotMinutes * MINUTE <= o.to.getTime(); at += t.slotMinutes * MINUTE) {
      if (at >= earliest) out.push({ startsAt: new Date(at), endsAt: new Date(at + t.slotMinutes * MINUTE) });
    }
  }
  return out;
}
