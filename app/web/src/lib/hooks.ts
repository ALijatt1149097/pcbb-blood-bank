// Small pieces of behaviour shared by several screens.
import { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { FULL_NAME, SHORT_NAME } from './brand';
import { t, useLang } from './i18n';
import type { DonationRules } from './eligibility';

// The home page's tab reads "PCBB · Pakistan Central Blood Bank". Every other
// screen puts its own name first: "Sign in · PCBB".
const homeTitle = () => `${SHORT_NAME} · ${t(FULL_NAME)}`;

/** Sets the browser tab title, so tabs, history and screen readers name the screen. */
export function useDocumentTitle(title?: string) {
  // The home page's title holds the name, which has an Urdu form, so it follows the language.
  const lang = useLang();
  useEffect(() => {
    document.title = title ? `${title} · ${SHORT_NAME}` : homeTitle();
    return () => {
      document.title = homeTitle();
    };
  }, [title, lang]);
}

/**
 * Moving to another screen starts at its top, like opening a new page.
 * An address that ends in "#faq" scrolls to that part instead, also when the
 * page is opened directly (the browser cannot do that itself, because the
 * content is drawn after the page loads).
 */
export function useScrollOnNavigate() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    const target = hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null;
    if (target) target.scrollIntoView();
    else window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [pathname, hash]);
}

/** What the API tells everyone, signed in or not. See app/api/src/routes/public.ts. */
export interface PublicSummary {
  donors: number;
  donations: number;
  hospitals: number;
  /** Public appeals for donors that are on the board right now. */
  openAppeals?: number;
  rules: DonationRules;
  countedAt: string;
}

export type SummaryState =
  | { status: 'loading'; data: null }
  | { status: 'ready'; data: PublicSummary }
  | { status: 'unavailable'; data: null };

/** Loads the public totals once. The page works without them, so a failure is not an error screen. */
export function usePublicSummary(): SummaryState {
  const [state, setState] = useState<SummaryState>({ status: 'loading', data: null });
  useEffect(() => {
    let current = true;
    api<PublicSummary>('/public/summary')
      .then((data) => current && setState({ status: 'ready', data }))
      .catch(() => current && setState({ status: 'unavailable', data: null }));
    return () => {
      current = false;
    };
  }, []);
  return state;
}

/**
 * Tells which part of a long page the visitor is reading, so the menu can
 * mark it. The part crossing a line a little above the middle of the window
 * counts as the current one.
 */
export function useActiveSection(ids: readonly string[]): string | null {
  const [active, setActive] = useState<string | null>(null);
  const key = ids.join(' ');
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActive(entry.target.id);
          else setActive((now) => (now === entry.target.id ? null : now));
        }
      },
      { rootMargin: '-35% 0px -60% 0px' },
    );
    for (const id of key.split(' ')) {
      const element = document.getElementById(id);
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [key]);
  return active;
}

/**
 * Loads something from the API when a screen opens, and again whenever the
 * path changes (another page of a list, another filter). `reload` fetches
 * it afresh, for example after a button changed it. `put` shows an answer
 * the screen already has, such as the one a button press got back.
 *
 * A null path means "nothing to load", for a part of a screen that this
 * person's role does not use.
 */
export function useLoad<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (path === null) return;
    // If the path changes before the answer arrives, the late answer is dropped.
    let current = true;
    setError('');
    api<T>(path)
      .then((answer) => current && setData(answer))
      .catch((e) => current && setError(errorMessage(e)));
    return () => {
      current = false;
    };
  }, [path, round]);

  const reload = useCallback(() => setRound((n) => n + 1), []);
  return { data, error, reload, put: setData };
}
