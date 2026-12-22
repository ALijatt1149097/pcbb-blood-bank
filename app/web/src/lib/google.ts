// "Continue with Google", as far as the web pages are concerned: is it
// switched on, where does the button lead, and what to say when a Google
// sign-in did not go through. The real work happens on the server
// (app/api/src/routes/google.ts). Nothing from Google is loaded into the
// page: the button is a plain link to our own server, which sends the
// browser on to Google.
import { useEffect, useState } from 'react';
import { api } from '../api';

export interface GoogleStatus {
  /** False until the site's owner has registered it with Google. The button is not shown then. */
  enabled: boolean;
  /** Set for a few minutes after a Google sign-in with an account PCBB does not know yet. */
  pending: { email: string } | null;
}

const OFF: GoogleStatus = { enabled: false, pending: null };

/**
 * Asks the server once. `null` while the answer is on its way. If the
 * question fails, Google sign-in simply is not offered: signing in with a
 * password must never depend on it.
 */
export function useGoogleStatus(): GoogleStatus | null {
  const [status, setStatus] = useState<GoogleStatus | null>(null);
  useEffect(() => {
    let current = true;
    api<GoogleStatus>('/auth/google')
      .then((answer) => current && setStatus({ enabled: answer.enabled === true, pending: answer.pending ?? null }))
      .catch(() => current && setStatus(OFF));
    return () => {
      current = false;
    };
  }, []);
  return status;
}

/**
 * The PCBB Android app shows this site inside the app. Google does not allow
 * its sign-in page there, so a Google button would lead nowhere. The app
 * adds "PCBBAndroid" to the browser's name so the pages can tell.
 */
export const insideAndroidApp = (): boolean => /PCBBAndroid/.test(navigator.userAgent);

/** Where the Google button leads. `next` is the page inside the app to open after signing in. */
export const googleStartUrl = (next?: string): string =>
  `/api/auth/google/start${next && next !== '/dashboard' ? `?next=${encodeURIComponent(next)}` : ''}`;

/**
 * The server sends people back with a short note in the address, such as
 * /login?google=cancelled. These are the words for each note.
 */
export const GOOGLE_NOTES: Record<string, { kind: 'error' | 'success' | 'info'; text: string }> = {
  off: { kind: 'info', text: 'Google sign-in is not available on this site. Sign in with your login ID and password.' },
  turned_off: { kind: 'error', text: 'This account has been turned off. Ask an administrator to turn it back on.' },
  cancelled: { kind: 'info', text: 'You cancelled the Google sign-in. Nothing was changed.' },
  expired: { kind: 'error', text: 'That Google sign-in ran out of time or was started somewhere else. Please try again.' },
  failed: { kind: 'error', text: 'Google sign-in did not work this time. Try again, or use your login ID and password.' },
  unreachable: { kind: 'error', text: 'We could not reach Google just now. Try again in a moment, or use your login ID and password.' },
  unverified: {
    kind: 'error',
    text: 'Google has not verified the email address of that Google account. Verify it with Google first, or choose a different account.',
  },
  connected: { kind: 'success', text: 'Your Google account is connected. From now on you can sign in with Google.' },
  taken: { kind: 'error', text: 'That Google account already opens a different PCBB account. Choose another Google account.' },
};
