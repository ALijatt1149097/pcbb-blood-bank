// Small helpers for showing and checking values the same way on every screen.
import { msg, screenLang, t } from './i18n';

/** Dates use Urdu month names in Urdu, with the same digits as in English (0-9), as Pakistani forms and cards do. */
export const dateLocale = () => (screenLang() === 'ur' ? 'ur-PK-u-nu-latn' : 'en-GB');

/** Adds the dashes while typing: 3520212345671 becomes 35202-1234567-1. */
export function formatCnic(value: string): string {
  const d = value.replace(/\D/g, '').slice(0, 13);
  return [d.slice(0, 5), d.slice(5, 12), d.slice(12)].filter(Boolean).join('-');
}

export const isCnic = (value: string): boolean => /^\d{5}-\d{7}-\d$/.test(value);

/** Today as YYYY-MM-DD, in the visitor's own time zone. Used as the latest date a date box accepts. */
export function today(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

/** 1990-05-21 becomes 21 May 1990. An empty value becomes a dash. */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '–';
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** 2026-12-22T06:24:00Z becomes 22 Dec 2026, 11:24, in the reader's own time zone. */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '–';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** How long a bag may still be used, in words. */
export function daysLeftText(daysLeft: number): string {
  if (daysLeft < 0) return daysLeft === -1 ? t('Expired 1 day ago') : t('Expired {n} days ago', { n: -daysLeft });
  if (daysLeft === 0) return t('Last day today');
  return daysLeft === 1 ? t('1 day left') : t('{n} days left', { n: daysLeft });
}

/** 1 bag, 2 bags. */
export const bags = (count: number): string => (count === 1 ? t('1 bag') : t('{n} bags', { n: count }));

/**
 * The same password rules the server applies, so people see what is wrong
 * while they type. The server checks again: this is only for convenience.
 */
export function passwordChecks(password: string) {
  return [
    { label: msg('At least 10 characters'), ok: password.length >= 10 },
    { label: msg('At least one letter'), ok: /\p{L}/u.test(password) },
    { label: msg('At least one number'), ok: /\d/.test(password) },
  ];
}
