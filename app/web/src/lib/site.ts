// What an administrator has set for the whole site: the announcement shown
// at the top of every page, and whether new accounts may be created. See
// app/api/src/lib/settings.ts.
//
// It is asked for once when the app opens and shared by every screen. If it
// cannot be loaded the site carries on as normal: no announcement, sign-up
// open. (The server makes the real decision about sign-up either way.)
import { useEffect, useState } from 'react';
import { api } from '../api';

export interface PublicSite {
  announcement: { text: string; tone: 'INFO' | 'URGENT' } | null;
  registrationOpen: boolean;
  /** What to tell a visitor while sign-up is paused. */
  registrationMessage: string | null;
  /**
   * 'nadra': every new person is checked with the ID service.
   * 'open': nobody is; the sign-up forms ask for name, gender and city too.
   */
  idCheck?: 'nadra' | 'open';
}

const NORMAL: PublicSite = { announcement: null, registrationOpen: true, registrationMessage: null };

let kept: Promise<PublicSite> | null = null;
const screens = new Set<(site: PublicSite) => void>();

function load(): Promise<PublicSite> {
  kept ??= api<PublicSite>('/public/site').catch(() => NORMAL);
  return kept;
}

/** Asks the server again, and updates every screen that shows the settings. The admin screens call it after a change. */
export function refreshSite(): void {
  kept = null;
  const asked = load();
  asked.then((site) => {
    // A newer refresh may have started while this one was on its way.
    if (kept === asked) screens.forEach((show) => show(site));
  });
}

/** Throws the kept answer away without asking again. For the tests. */
export function forgetSite(): void {
  kept = null;
}

/** The site settings, or null for the moment before they have arrived. */
export function useSite(): PublicSite | null {
  const [site, setSite] = useState<PublicSite | null>(null);
  useEffect(() => {
    let current = true;
    const show = (next: PublicSite) => current && setSite(next);
    screens.add(show);
    load().then(show);
    return () => {
      current = false;
      screens.delete(show);
    };
  }, []);
  return site;
}
