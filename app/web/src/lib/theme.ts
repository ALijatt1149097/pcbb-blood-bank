// The light and the dark look of PCBB.
//
// Which one shows is written on the page itself, as data-theme="light" or
// data-theme="dark" on <html>. The colours for each are in index.css and
// theme-dark.css. The rule for choosing:
//
//   1. If the person picked one with the sun and moon button, use that. The
//      pick is kept in this browser (localStorage), so it is still there on
//      the next visit.
//   2. Otherwise follow the device: a phone or laptop set to dark gets the
//      dark look, and the page changes with it, for example at sunset.
//
// public/theme.js applies the same rule before the page is first drawn.
import { useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'pcbb-theme';
/** The colour a phone gives the bar above the page, for each look. */
const BAR_COLOUR: Record<Theme, string> = { light: '#b91c1c', dark: '#0b1120' };

const listeners = new Set<() => void>();

const isTheme = (value: unknown): value is Theme => value === 'light' || value === 'dark';

/** What the person picked on this browser, if anything. */
function picked(): Theme | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return isTheme(value) ? value : null;
  } catch {
    return null; // storage is switched off in this browser
  }
}

const deviceQuery = (): MediaQueryList | null =>
  typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;

function deviceTheme(): Theme {
  return deviceQuery()?.matches ? 'dark' : 'light';
}

/** The look that is showing now. */
export function currentTheme(): Theme {
  const shown = document.documentElement.dataset.theme;
  return isTheme(shown) ? shown : (picked() ?? deviceTheme());
}

function show(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR_COLOUR[theme]);
  listeners.forEach((listener) => listener());
}

/** The person picks a look. It is remembered on this browser. */
export function chooseTheme(theme: Theme) {
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Not remembered, but it still applies until the page is closed.
  }
  show(theme);
}

let started = false;

/** Called once when the app starts: shows the right look and keeps following the device. */
export function startTheme() {
  show(picked() ?? deviceTheme());
  if (started) return;
  started = true;
  // The device changed between light and dark. Follow it, unless the person picked a look here.
  deviceQuery()?.addEventListener?.('change', () => {
    if (!picked()) show(deviceTheme());
  });
  // The person picked a look in another tab of this browser. Keep the tabs the same.
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY || event.key === null) show(picked() ?? deviceTheme());
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The look that is showing. The screen is drawn again when it changes. */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, currentTheme);
}
