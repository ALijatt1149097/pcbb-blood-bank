// Small helpers for showing and checking values the same way on every screen.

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
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/**
 * The same password rules the server applies, so people see what is wrong
 * while they type. The server checks again: this is only for convenience.
 */
export function passwordChecks(password: string) {
  return [
    { label: 'At least 10 characters', ok: password.length >= 10 },
    { label: 'At least one letter', ok: /\p{L}/u.test(password) },
    { label: 'At least one number', ok: /\d/.test(password) },
  ];
}
