// Pieces shared by the admin control panel and the activity log.
import { msg, rich, t } from '../lib/i18n';
import { useEffect, useRef, useState, type FormEvent, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Ban, CircleAlert, CircleCheck, Clock, TriangleAlert } from 'lucide-react';
import { ApiError, errorMessage, ROLE_LABELS } from '../api';
import { actionText, isProblem, type AccountStatus, type AuditLine } from '../lib/admin';
import { formatDateTime } from '../lib/format';
import { Chip } from './supply';
import { Alert, Button, PasswordField } from './ui';

// ------------------------------------------------------------------- Menu

const SECTIONS: { to: string; label: string; end?: boolean }[] = [
  { to: '/admin', label: msg('Overview'), end: true },
  { to: '/admin/accounts', label: msg('Accounts') },
  { to: '/admin/hospitals', label: msg('Hospitals') },
  { to: '/admin/settings', label: msg('Site settings') },
  { to: '/activity', label: msg('Activity log') },
];

/** The row of sections at the top of every admin screen. */
export function AdminNav() {
  return (
    <nav aria-label={t('Admin sections')} className="mb-6 flex flex-wrap gap-1 border-b border-slate-200 pb-3">
      {SECTIONS.map((section) => (
        <NavLink
          key={section.to}
          to={section.to}
          end={section.end}
          className={({ isActive }) =>
            `inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold ${
              isActive ? 'bg-slate-900 text-slate-50' : 'text-slate-700 hover:bg-slate-200'
            }`
          }
        >
          {t(section.label)}
        </NavLink>
      ))}
    </nav>
  );
}

// ----------------------------------------------------------------- Labels

const STATUS_LOOK = {
  ACTIVE: { label: msg('Active'), tone: 'green', icon: CircleCheck },
  WAITING: { label: msg('No password yet'), tone: 'amber', icon: Clock },
  OFF: { label: msg('Turned off'), tone: 'grey', icon: Ban },
} as const;

export function AccountChip({ status }: { status: AccountStatus }) {
  const look = STATUS_LOOK[status];
  return (
    <Chip tone={look.tone} icon={look.icon}>
      {t(look.label)}
    </Chip>
  );
}

/** "Working" or "Not answering", for one part of the system. */
export function HealthChip({ ok }: { ok: boolean }) {
  return ok ? (
    <Chip tone="green" icon={CircleCheck}>
      {t('Working')}
    </Chip>
  ) : (
    <Chip tone="red" icon={CircleAlert}>
      {t('Not answering')}
    </Chip>
  );
}

// ------------------------------------------------------------ Text boxes

/** A box for a few lines of text, with a count of what is left. */
export function TextArea({
  label, hint, error, id, value, maxLength, ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string; error?: string; id: string; value: string }) {
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-error` : '', maxLength ? `${id}-count` : ''].filter(Boolean).join(' ') || undefined;
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-slate-800">
        {label}
      </label>
      <textarea
        id={id}
        rows={3}
        value={value}
        maxLength={maxLength}
        aria-describedby={describedBy}
        aria-invalid={error ? true : undefined}
        {...props}
        className={`mt-1 block w-full rounded-lg border bg-white px-3 py-2 text-base ${error ? 'border-red-600' : 'border-slate-500'}`}
      />
      <div className="mt-1 flex flex-wrap justify-between gap-x-4 text-sm text-slate-600">
        {hint && <p id={`${id}-hint`}>{hint}</p>}
        {maxLength && (
          <p id={`${id}-count`} className="ms-auto tabular-nums">
            {t('{n} of {max} characters', { n: value.length, max: maxLength })}
          </p>
        )}
      </div>
      {error && (
        <p id={`${id}-error`} className="mt-1 text-sm font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

// ------------------------------------------------------- Filters in the address

/**
 * A filter that lives in the page address. The address follows a click a
 * moment later (the next list is fetched first), so the control itself keeps
 * its own copy and shows the new choice at once.
 */
export function useShown<T>(value: T): [T, (next: T) => void] {
  const [shown, setShown] = useState(value);
  useEffect(() => setShown(value), [value]);
  return [shown, setShown];
}

// ------------------------------------------------- Changes that need a password
//
// Anything that gives, takes away or unlocks super admin power makes the
// server ask for the admin's own password again (it answers 403 with the
// code CONFIRM_PASSWORD). useAdminChange sends a change, and when that
// answer comes back it keeps the change and lets ConfirmPassword ask.

interface Waiting {
  what: string;
  run: (adminPassword?: string) => Promise<unknown>;
  done: (answer: unknown) => void;
}

export function useAdminChange() {
  const [waiting, setWaiting] = useState<Waiting | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function attempt(change: Waiting, adminPassword?: string) {
    setError('');
    setBusy(true);
    try {
      const answer = await change.run(adminPassword);
      setWaiting(null);
      change.done(answer);
    } catch (e) {
      if (e instanceof ApiError && e.data.code === 'CONFIRM_PASSWORD') {
        setWaiting(change);
        // The first time the server only asks. After that the password was wrong.
        if (adminPassword) setError(errorMessage(e));
      } else {
        setWaiting(null);
        setError(errorMessage(e));
      }
    } finally {
      setBusy(false);
    }
  }

  return {
    /** The change waiting for the admin's password, if any. */
    waiting,
    error,
    busy,
    /**
     * Sends a change. `what` says in a few words what it does, for the
     * password question. `run` makes the call, with the password when one is given.
     */
    start<T>(what: string, run: (adminPassword?: string) => Promise<T>, done: (answer: T) => void) {
      return attempt({ what, run, done: done as (answer: unknown) => void });
    },
    confirm(adminPassword: string) {
      return waiting ? attempt(waiting, adminPassword) : Promise.resolve();
    },
    cancel() {
      setWaiting(null);
      setError('');
    },
    clearError: () => setError(''),
  };
}

/** Asks for the admin's own password when the server wants it for a change. */
export function ConfirmPassword({ change }: { change: ReturnType<typeof useAdminChange> }) {
  const [password, setPassword] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const asking = change.waiting !== null;

  // Put the keyboard in the password box as soon as the question appears.
  useEffect(() => {
    if (asking) {
      setPassword('');
      box.current?.querySelector('input')?.focus();
    }
  }, [asking]);

  if (!change.waiting) return change.error ? <Alert>{change.error}</Alert> : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (password) change.confirm(password);
  }

  return (
    <div ref={box} className="rounded-xl border-2 border-amber-500 bg-amber-50 p-4">
      <form onSubmit={submit} className="space-y-3" noValidate>
        <h2 className="flex items-center gap-2 text-base font-semibold text-amber-950">
          <TriangleAlert className="h-5 w-5 shrink-0" aria-hidden="true" />
          {t('Confirm it is you')}
        </h2>
        <p className="text-sm text-amber-950">
          {t('You are about to {what}. This touches super admin power, so PCBB asks for your own password again before it goes ahead.', { what: change.waiting.what })}
        </p>
        {change.error && <Alert>{change.error}</Alert>}
        <PasswordField
          id="adminPassword"
          label={t('Your password')}
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={change.busy || !password}>
            {change.busy ? t('Checking…') : t('Confirm and go ahead')}
          </Button>
          <Button type="button" variant="secondary" onClick={change.cancel}>
            {t('Cancel')}
          </Button>
        </div>
      </form>
    </div>
  );
}

// ----------------------------------------------------------- One-time code

/**
 * Shows the one-time code for a new or reset staff account, with what to do
 * with it. The server keeps only a fingerprint, so this is the one moment
 * the code can be read.
 */
export function OneTimeCode({ code, expiresAt, validHours, fullName, email, children }: {
  code: string; expiresAt: string; validHours: number; fullName: string; email: string; children?: ReactNode;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      // Copying is only allowed on secure (https) pages. The code can still be selected by hand.
      setCopied(false);
    }
  }

  return (
    <div className="rounded-xl border-2 border-dashed border-amber-500 bg-amber-50 p-4" data-testid="one-time-code-box">
      <h2 className="text-base font-semibold text-amber-950">{rich('One-time code for {name}', { name: <bdi>{fullName}</bdi> })}</h2>
      <p className="my-2 select-all break-all font-mono text-2xl font-bold tracking-wider text-slate-900" data-testid="one-time-code">
        {code}
      </p>
      <p className="text-sm text-amber-950">
        {t('It is shown only this once. Pass it on in person or by phone, not in an email with the login ID.')}
      </p>
      <ol className="mt-3 list-decimal space-y-1 ps-5 text-sm text-amber-950">
        <li>
          {rich('{name} opens the sign-in page and chooses {link}.', { name: <bdi>{fullName}</bdi>, link: <strong>{t('Set your password with a code')}</strong> })}
        </li>
        <li>
          {rich('They enter their login ID {email}, this code, and a password of their own.', { email: <strong className="break-all"><bdi dir="ltr">{email}</bdi></strong> })}
        </li>
        <li>
          {t('The code works once and runs out after {n} hours, on {when}. Five wrong tries cancel it.', { n: validHours, when: formatDateTime(expiresAt) })}
        </li>
      </ol>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" variant="secondary" onClick={copy}>
          {copied ? t('Copied ✓') : t('Copy code')}
        </Button>
        {children}
      </div>
      <p className="sr-only" role="status">
        {copied ? t('Code copied') : ''}
      </p>
    </div>
  );
}

// ------------------------------------------------------------ Activity log

/** Lines of the activity log as a table. `who` false leaves the person out, for a list about one person. */
export function ActivityTable({ lines, who = true, linkPeople = false, empty }: {
  lines: AuditLine[]; who?: boolean; linkPeople?: boolean; empty: string;
}) {
  return (
    // On a phone the table scrolls sideways. A keyboard user can only scroll it if it can take the focus, so it can.
    <div tabIndex={0} role="region" aria-label={t('Activity')} className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full text-start text-sm">
        <thead className="bg-slate-100 text-slate-700">
          <tr>
            <th scope="col" className="px-4 py-3">{t('When')}</th>
            {who && <th scope="col" className="px-4 py-3">{t('Who')}</th>}
            <th scope="col" className="px-4 py-3">{t('What happened')}</th>
            <th scope="col" className="px-4 py-3">{t('Details')}</th>
            <th scope="col" className="px-4 py-3">{t('From address')}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.id} className="border-t border-slate-200 align-top">
              <td className="whitespace-nowrap px-4 py-3 tabular-nums">{formatDateTime(line.at)}</td>
              {who && (
                <td className="px-4 py-3">
                  {line.by ? (
                    <>
                      {linkPeople ? (
                        <Link to={`/admin/accounts/${line.by.id}`} className="font-medium text-blue-800 underline">
                          <bdi>{line.by.fullName}</bdi>
                        </Link>
                      ) : (
                        <bdi className="font-medium">{line.by.fullName}</bdi>
                      )}
                      <span className="block text-xs text-slate-600">{t(ROLE_LABELS[line.by.role])}</span>
                    </>
                  ) : (
                    <span className="text-slate-600">{t('Not signed in')}</span>
                  )}
                </td>
              )}
              <td className="px-4 py-3">
                <span className="inline-flex items-start gap-1.5">
                  {isProblem(line.action) && <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />}
                  <span className={isProblem(line.action) ? 'font-semibold text-red-800' : 'font-medium'}>{actionText(line)}</span>
                </span>
                {/* The name the system itself uses, for searching and for matching with the code. */}
                <bdi dir="ltr" className="block font-mono text-xs text-slate-600 rtl:text-end">{line.action}</bdi>
              </td>
              <td className="max-w-xs break-words px-4 py-3 text-slate-700"><bdi className="block">{line.detail ?? '–'}</bdi></td>
              <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-700"><bdi dir="ltr">{line.ip ?? '–'}</bdi></td>
            </tr>
          ))}
          {lines.length === 0 && (
            <tr>
              <td colSpan={who ? 5 : 4} className="px-4 py-8 text-center text-slate-600">
                {empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
