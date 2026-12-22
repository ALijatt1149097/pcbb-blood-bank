// Small reusable building blocks, so every screen looks and behaves the same.
import { useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CircleAlert } from 'lucide-react';
import { contentLanguage, EnglishOnlyNote, LanguageSwitch, t } from '../lib/i18n';
import { FULL_NAME, SHORT_NAME } from '../lib/brand';
import { useDocumentTitle } from '../lib/hooks';
import { ThemeSwitch } from './ThemeSwitch';

export type ButtonVariant = 'primary' | 'secondary' | 'onDark' | 'onDarkOutline';
export type ButtonSize = 'md' | 'lg';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-brand-600 text-white hover:bg-brand-700',
  secondary: 'bg-white text-slate-800 border border-slate-300 hover:bg-slate-100',
  // For buttons that sit on a dark or red background.
  onDark: 'bg-white text-brand-800 hover:bg-brand-50',
  onDarkOutline: 'border border-white/70 text-white hover:bg-white/10',
};
// Both sizes are at least 44 pixels tall, the smallest size that is easy to tap.
const BUTTON_SIZES: Record<ButtonSize, string> = {
  md: 'min-h-11 px-4 text-sm',
  lg: 'min-h-12 px-6 text-base',
};

/** The look shared by everything that should read as a button, whether it is a button or a link. */
export const buttonClass = (variant: ButtonVariant = 'primary', size: ButtonSize = 'md'): string =>
  `inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg font-semibold transition-colors ${BUTTON_SIZES[size]} ${BUTTON_VARIANTS[variant]}`;

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return (
    <button {...props} className={`${buttonClass(variant)} disabled:cursor-not-allowed disabled:opacity-60 ${className}`} />
  );
}

export function Field({
  label,
  hint,
  error,
  id,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string; id: string }) {
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
  // Emails, passwords, numbers and dates are typed left to right in every language.
  const latin = ['email', 'password', 'tel', 'number', 'date', 'time', 'url'].includes(props.type ?? '') || props.inputMode === 'numeric';
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-slate-800">
        {label}
      </label>
      <input
        id={id}
        aria-describedby={describedBy}
        aria-invalid={error ? true : undefined}
        dir={latin ? 'ltr' : undefined}
        {...props}
        className={`mt-1 block min-h-11 w-full rounded-lg border bg-white px-3 text-base ${error ? 'border-red-600' : 'border-slate-500'}`}
      />
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-sm text-slate-600">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1 text-sm font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

export function Alert({ kind = 'error', children }: { kind?: 'error' | 'success' | 'info'; children: ReactNode }) {
  const styles = {
    error: 'border-red-300 bg-red-50 text-red-900',
    success: 'border-green-300 bg-green-50 text-green-900',
    info: 'border-blue-300 bg-blue-50 text-blue-900',
  }[kind];
  return (
    <div role={kind === 'error' ? 'alert' : 'status'} className={`rounded-lg border px-4 py-3 text-sm ${styles}`}>
      {children}
    </div>
  );
}

export function BloodBadge({ group }: { group: string | null }) {
  if (!group) {
    return (
      <span className="inline-flex min-w-11 justify-center rounded-md bg-slate-100 px-2 py-0.5 text-sm text-slate-700" title={t('Blood group not recorded yet')}>
        {t('Not set')}
      </span>
    );
  }
  return (
    <span dir="ltr" className="inline-flex min-w-11 justify-center rounded-md bg-brand-100 px-2 py-0.5 text-sm font-bold text-brand-700">
      {group}
    </span>
  );
}

/**
 * The heading of a signed-in screen. It also names the browser tab. Give
 * `tabTitle` when the heading holds a person's name, so that names do not end
 * up in the browser's history on a shared computer.
 */
export function PageTitle({ title, tabTitle, children }: { title: string; tabTitle?: string; children?: ReactNode }) {
  useDocumentTitle(tabTitle ?? title);
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 className="font-display text-3xl font-extrabold tracking-tight text-slate-950">{title}</h1>
      {children}
    </div>
  );
}

export function Card({ title, children, className = '' }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-slate-200 bg-white p-6 ${className}`}>
      {title && <h2 className="mb-3 text-lg font-semibold">{title}</h2>}
      {children}
    </section>
  );
}

/** A password box with a button to show what was typed, which prevents typing mistakes. */
export function PasswordField(props: Omit<Parameters<typeof Field>[0], 'type'>) {
  const [shown, setShown] = useState(false);
  return (
    <div>
      {/* Still typed left to right while it is shown as plain text. */}
      <Field {...props} dir="ltr" type={shown ? 'text' : 'password'} />
      <button
        type="button"
        onClick={() => setShown(!shown)}
        aria-pressed={shown}
        className="mt-1 min-h-8 text-sm font-medium text-blue-800 underline"
      >
        {t(shown ? 'Hide {what}' : 'Show {what}', { what: props.label.toLowerCase() })}
      </button>
    </div>
  );
}

export function Select({
  label,
  hint,
  error,
  id,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { label: string; hint?: string; error?: string; id: string }) {
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-slate-800">
        {label}
      </label>
      <select
        id={id}
        aria-describedby={describedBy}
        aria-invalid={error ? true : undefined}
        {...props}
        className={`mt-1 block min-h-11 w-full rounded-lg border bg-white px-3 text-base ${error ? 'border-red-600' : 'border-slate-500'}`}
      >
        {children}
      </select>
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-sm text-slate-600">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1 text-sm font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

/** A link that looks like the buttons, for moving to another screen. */
export function ButtonLink({
  to,
  variant = 'primary',
  size = 'md',
  className = '',
  children,
}: {
  to: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link to={to} className={`${buttonClass(variant, size)} ${className}`}>
      {children}
    </Link>
  );
}

/** The frame around the screens people see before signing in. */
export function AuthShell({
  title,
  subtitle,
  wide,
  children,
}: {
  title: string;
  subtitle?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  useDocumentTitle(title);
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center px-4 py-8" {...contentLanguage()}>
      <div className="mb-4 flex w-full max-w-sm justify-end gap-2 sm:absolute sm:end-4 sm:top-4 sm:mb-0 sm:w-auto">
        <LanguageSwitch />
        <ThemeSwitch />
      </div>
      <div className={`w-full ${wide ? 'max-w-lg' : 'max-w-sm'}`}>
        <EnglishOnlyNote />
      </div>
      <div className={`w-full ${wide ? 'max-w-lg' : 'max-w-sm'} rounded-2xl border border-slate-200 bg-white p-8 shadow-sm`}>
        <div className="mb-6 text-center">
          {/* The logo leads back to the home page, as people expect of a logo. */}
          <Link to="/" className="inline-flex flex-col items-center rounded-lg px-2" aria-label={t('{name}, back to the home page', { name: t(FULL_NAME) })}>
            <img src="/drop.svg" alt="" className="h-12 w-12" />
            <span className="mt-2 text-sm font-semibold uppercase tracking-wide text-brand-700">{t(FULL_NAME)}</span>
          </Link>
          <h1 className="mt-1 font-display text-2xl font-bold">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
        </div>
        {children}
        <p className="mt-6 text-center text-xs text-slate-600">{t('Demo system. All records are fake.')}</p>
      </div>
      <p className="mt-4 text-sm">
        <Link to="/" className="inline-flex min-h-11 items-center font-medium text-blue-800 underline">
          <ArrowLeft className="me-1 h-4 w-4" aria-hidden="true" />
          {t('Back to the home page')}
        </Link>
      </p>
    </main>
  );
}

/**
 * Shows a recovery code once, with ways to keep it: copy or download.
 * The server stores only a fingerprint of the code, so this is the one
 * chance to save it.
 */
export function RecoveryCodeBox({ code, account }: { code: string; account?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      // Browsers only allow copying on secure (https) pages. The code can still be selected by hand.
      setCopied(false);
    }
  }

  function download() {
    const text = [
      t('{name} ({short}) recovery code', { name: t(FULL_NAME), short: SHORT_NAME }),
      ...(account ? [t('Account: {account}', { account })] : []),
      t('Code: {code}', { code }),
      '',
      t('Keep this somewhere safe and private. You need it, together with your CNIC card details, to set a new password if you forget yours.'),
      t('It works once. You get a new code each time you use it.'),
    ];
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text.join('\n') + '\n'], { type: 'text/plain' }));
    link.download = 'pcbb-recovery-code.txt';
    link.click();
    URL.revokeObjectURL(link.href);
  }

  return (
    <div className="rounded-xl border-2 border-dashed border-amber-500 bg-amber-50 p-4">
      <p className="text-sm font-semibold text-amber-950">{t('Your recovery code')}</p>
      <p dir="ltr" className="my-2 select-all break-all font-mono text-xl font-bold tracking-wider text-slate-900" data-testid="recovery-code">
        {code}
      </p>
      <p className="text-sm text-amber-950">
        {t('Write it down or save it now. It is shown only this once. You will need it, with your CNIC card, if you ever forget your password.')}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" variant="secondary" onClick={copy}>
          {copied ? t('Copied ✓') : t('Copy code')}
        </Button>
        <Button type="button" variant="secondary" onClick={download}>
          {t('Download as a file')}
        </Button>
      </div>
      <p className="sr-only" role="status">
        {copied ? t('Recovery code copied') : ''}
      </p>
    </div>
  );
}

/** A tick list of password rules that updates while the person types. */
export function PasswordRules({ checks }: { checks: { label: string; ok: boolean }[] }) {
  return (
    <ul className="mt-2 space-y-0.5 text-sm" aria-label={t('Password rules')}>
      {checks.map((c) => (
        <li key={c.label} className={c.ok ? 'text-green-800' : 'text-slate-600'}>
          <span aria-hidden="true">{c.ok ? '✓' : '○'}</span> {t(c.label)}
          <span className="sr-only"> {c.ok ? t('(done)') : t('(not yet)')}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * A row of headline numbers in one panel, with thin lines between them
 * instead of a box around each. `wide` says how many sit side by side on a
 * large screen. On a phone they go two across, and a number left alone on
 * the last line takes the whole line.
 */
export function Figures({ wide, children }: { wide: 3 | 4 | 5 | 6; children: ReactNode }) {
  const columns = {
    3: 'sm:grid-cols-3 sm:[&>li:last-child:nth-child(odd)]:col-span-1',
    4: 'lg:grid-cols-4 lg:[&>li:last-child:nth-child(odd)]:col-span-1',
    5: 'lg:grid-cols-5 lg:[&>li:last-child:nth-child(odd)]:col-span-1',
    6: 'sm:grid-cols-3 sm:[&>li:last-child:nth-child(odd)]:col-span-1 lg:grid-cols-6',
  }[wide];
  return (
    <ul className={`grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-slate-200 ring-1 ring-slate-200 [&>li:last-child:nth-child(odd)]:col-span-2 ${columns}`}>
      {children}
    </ul>
  );
}

/** One number that links to the list behind it. `alert` marks work that should not wait. */
export function Figure({ to, count, label, note, alert = false }: { to: string; count: number; label: string; note?: string; alert?: boolean }) {
  const urgent = alert && count > 0;
  return (
    <li className="bg-white">
      {/* The focus ring is drawn inside the link, because the panel cuts off anything outside it. */}
      <Link to={to} className="block h-full px-5 py-5 hover:bg-slate-50 focus-visible:-outline-offset-2">
        <span
          className={`flex items-center gap-2 font-display text-4xl font-extrabold tabular-nums leading-none tracking-tight ${
            urgent ? 'text-red-700' : count > 0 ? 'text-slate-950' : 'text-slate-500'
          }`}
        >
          {count.toLocaleString('en-GB')}
          {/* Urgent is said with a sign and with words below, not with the red colour alone. */}
          {urgent && <CircleAlert className="h-5 w-5" aria-hidden="true" />}
        </span>
        <span className="mt-2 block text-sm font-medium text-slate-800">{label}</span>
        {note && <span className={`mt-0.5 block text-sm ${urgent ? 'font-semibold text-red-800' : 'text-slate-600'}`}>{note}</span>}
      </Link>
    </li>
  );
}
