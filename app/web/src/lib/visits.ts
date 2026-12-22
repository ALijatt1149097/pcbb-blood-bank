// Small helpers for the appointment screens: how days and times are worded,
// and the calendar file a donor can save.
import type { Visit } from '../api';
import { FULL_NAME } from './brand';
import { dateLocale, formatDate } from './format';
import { screenLang, t } from './i18n';

const asDate = (day: string): Date => new Date(`${day.slice(0, 10)}T00:00:00Z`);
// Some browsers put a comma after the weekday ("Thursday, 24 December") and some do not. It is taken
// out, so everyone reads the same words.
const words = (day: string, options: Intl.DateTimeFormatOptions): string =>
  asDate(day).toLocaleDateString(dateLocale(), { ...options, timeZone: 'UTC' }).replace(/[,،]/g, '');

/** 10:30 becomes 10:30 am, 13:00 becomes 1:00 pm. The 12-hour clock is the one people here use. */
export function timeText(slot: string): string {
  const hour = Number(slot.slice(0, 2));
  const time = `${hour % 12 === 0 ? 12 : hour % 12}:${slot.slice(3, 5)} ${hour < 12 ? 'am' : 'pm'}`;
  // Inside an Urdu sentence the clock time is kept together, left to right.
  return screenLang() === 'ur' ? `\u2066${time}\u2069` : time;
}

/** Thursday 24 December 2026. */
export const dayLong = (day: string): string => words(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
/** Thu 24 Dec. */
export const dayShort = (day: string): string => words(day, { weekday: 'short', day: 'numeric', month: 'short' });
/** Thursday 24 December. */
export const dayName = (day: string): string => words(day, { weekday: 'long', day: 'numeric', month: 'long' });
/** December 2026. */
export const monthName = (day: string): string => words(day, { month: 'long', year: 'numeric' });
export const dayNumber = (day: string): number => asDate(day).getUTCDate();
/** 0 for Monday up to 6 for Sunday: the column of a calendar that starts its week on Monday. */
export const weekColumn = (day: string): number => (asDate(day).getUTCDay() + 6) % 7;

/** Moves a day forwards or backwards. */
export function shiftDay(day: string, by: number): string {
  return new Date(asDate(day).getTime() + by * 24 * 3600 * 1000).toISOString().slice(0, 10);
}

/** "Thu 24 Dec, 10:30 am" for one line about a visit. */
export const whenText = (visit: { day: string; slot: string }): string => `${dayShort(visit.day)}, ${timeText(visit.slot)}`;

/** The time of day of a moment, on the reader's own clock: 10:27 am. */
export function clockText(moment: string): string {
  const date = new Date(moment);
  if (Number.isNaN(date.getTime())) return '';
  return timeText(`${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`);
}

/** 1 place, 2 places. */
export const places = (count: number): string => `${count} ${count === 1 ? 'place' : 'places'}`;

// ------------------------------------------------------------ Calendar file

const stamp = (date: Date): string => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
// Commas, semicolons and line breaks have a meaning in a calendar file, so they are escaped.
const escaped = (text: string): string => text.replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\n/g, '\\n');

/**
 * The visit as a calendar file (.ics), which every calendar app can open.
 * It is made in the browser from what is already on the screen.
 */
export function calendarFile(visit: Visit, now: Date = new Date()): string {
  const start = new Date(visit.startsAt);
  const end = new Date(start.getTime() + 30 * 60 * 1000);
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//PCBB//Appointments//EN',
    'BEGIN:VEVENT',
    `UID:${visit.id}@pcbb`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${escaped(`Blood donation at ${visit.centre.name}`)}`,
    `LOCATION:${escaped(visit.centre.address)}`,
    `DESCRIPTION:${escaped(`${FULL_NAME}, appointment ${visit.number}.\nBring your CNIC card. Eat a meal and drink water before you come.`)}`,
    // A reminder the evening before would be too early to act on, an hour before is too late to eat.
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:Blood donation in 3 hours',
    'TRIGGER:-PT3H',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}

/** Hands a made-up file to the browser to save. */
export function saveFile(name: string, content: string, type: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

/**
 * Why a visit cannot be booked. The server gives an English sentence
 * (app/api/src/routes/appointments.ts). Its sentences are recognised here,
 * so they can be shown in Urdu too. Anything else is shown as it came.
 */
export function bookingReason(reason: string | null, eligibility: (reason: string) => string): string {
  if (!reason) return '';
  const open = /^There is already a visit booked \((.+)\)\. Change or cancel it first$/.exec(reason);
  if (open) return t('There is already a visit booked ({number}). Change or cancel it first', { number: `\u2066${open[1]}\u2069` });
  const early = /^The next donation is possible from (\d{4}-\d{2}-\d{2})\. Booking opens (\d+) days before that$/.exec(reason);
  if (early) return t('The next donation is possible from {date}. Booking opens {days} days before that', { date: formatDate(early[1]), days: early[2]! });
  const missed = /^(\d+) booked visits were missed in the last (\d+) days, so online booking is paused\. Phone or visit the blood bank and the staff will book for you$/.exec(reason);
  if (missed) {
    return t('{n} booked visits were missed in the last {days} days, so online booking is paused. Phone or visit the blood bank and the staff will book for you', { n: missed[1]!, days: missed[2]! });
  }
  return eligibility(reason);
}
