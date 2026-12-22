// The "Continue with Google" button, and the short note shown when a Google
// sign-in did not go through.
import { useSearchParams } from 'react-router-dom';
import { GOOGLE_NOTES, googleStartUrl, insideAndroidApp, type GoogleStatus } from '../lib/google';
import { Alert } from './ui';

/** Google's "G", drawn here so that no file has to be fetched from Google. */
export function GoogleLogo({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

/** The look Google asks for: its logo on a white button with a grey border and dark text. */
export const googleButtonClass =
  'inline-flex min-h-11 w-full items-center justify-center gap-3 rounded-lg border border-slate-400 bg-white px-4 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-100';

/**
 * A line saying "or", then the Google button. Draws nothing when Google
 * sign-in is switched off on this site, while that is still being asked, or
 * inside the Android app (where Google's page cannot be shown).
 *
 * It is a plain link, not a script: our own server sends the browser on to
 * Google, so the page loads nothing from Google at all.
 */
export function GoogleSignIn({ status, next, divider = true }: { status: GoogleStatus | null; next?: string; divider?: boolean }) {
  if (!status?.enabled || insideAndroidApp()) return null;
  return (
    <div className={divider ? 'mt-6' : ''}>
      {divider && (
        <div className="mb-4 flex items-center gap-3 text-sm text-slate-600">
          <span className="h-px flex-1 bg-slate-300" aria-hidden="true" />
          or
          <span className="h-px flex-1 bg-slate-300" aria-hidden="true" />
        </div>
      )}
      <a href={googleStartUrl(next)} className={googleButtonClass}>
        <GoogleLogo />
        Continue with Google
      </a>
    </div>
  );
}

/** Shows the note for an address such as /login?google=cancelled. Draws nothing otherwise. */
export function GoogleNote() {
  const [params] = useSearchParams();
  const note = GOOGLE_NOTES[params.get('google') ?? ''];
  return note ? <Alert kind={note.kind}>{note.text}</Alert> : null;
}
