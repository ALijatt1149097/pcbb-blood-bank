// The two languages of PCBB: English and Urdu.
//
// How it works, in short:
//   - Every screen writes its words in English, wrapped in t('...').
//   - In English, t() hands the same words back.
//   - In Urdu, t() looks the English words up in the Urdu word list
//     (lib/i18n-ur.ts) and hands back the Urdu. Words that are not in the
//     list yet stay in English, so nothing ever goes blank.
//
// The choice is remembered in the browser (localStorage), so the site opens
// in the same language next time. Urdu is written right to left, so the
// whole page is told to turn around (dir="rtl" on <html>).
//
// The Urdu word list and the Urdu typeface are only downloaded when someone
// chooses Urdu. An English-only visit does not pay for them.
import { Fragment, useSyncExternalStore, type ReactNode } from 'react';
import { Languages } from 'lucide-react';

export type Lang = 'en' | 'ur';
export type Words = Record<string, string>;

const STORAGE_KEY = 'pcbb-language';

let lang: Lang = 'en';
let urdu: Words | null = null;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The language the person chose. */
export const currentLang = (): Lang => lang;

// Whether the screen on show has its Urdu words (see the list near the end
// of this file). App.tsx tells us on every move to another screen.
let screenReady = true;

/** True when the screen's own words should come out in Urdu: Urdu is chosen, and this screen has been translated. */
const inUrdu = (): boolean => lang === 'ur' && urdu !== null && screenReady;

/** The language of the screen's own words. A screen not translated yet stays English, dates included. */
export const screenLang = (): Lang => (inUrdu() ? 'ur' : 'en');

/** Tells the browser (and screen readers) which language and direction the page is in. */
function markDocument() {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ur' ? 'rtl' : 'ltr';
}

function remembered(): Lang {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'ur' ? 'ur' : 'en';
  } catch {
    // Private windows can refuse storage. English is the fallback.
    return 'en';
  }
}

/** Switches the language, remembers the choice, and redraws every screen that shows words. */
export async function setLang(next: Lang): Promise<void> {
  if (next === 'ur' && !urdu) urdu = (await import('./i18n-ur')).UR;
  lang = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // The choice then lasts until the page is closed.
  }
  markDocument();
  listeners.forEach((listener) => listener());
}

/** Called once before the first screen is drawn: brings back the language chosen last time. */
export async function startLanguage(): Promise<void> {
  const saved = remembered();
  if (saved === 'ur') {
    try {
      await setLang('ur');
      return;
    } catch {
      // The Urdu word list could not be fetched. The site still works in English.
    }
  }
  markDocument();
}

const fill = (text: string, values?: Record<string, string | number>) =>
  values ? text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole)) : text;

/**
 * The words in the current language. `{name}` in the words is replaced by
 * the value given for it: t('Welcome, {name}', { name: 'Sara' }).
 */
export function t(english: string, values?: Record<string, string | number>): string {
  return fill(inUrdu() ? (urdu![english] ?? english) : english, values);
}

/**
 * The same, for the frame around every screen: the menus, the top bar and
 * the footer. These are in Urdu on every screen once Urdu is chosen, also
 * around a screen whose own words are still in English.
 */
export function tc(english: string, values?: Record<string, string | number>): string {
  return fill(lang === 'ur' && urdu ? (urdu[english] ?? english) : english, values);
}

/**
 * The same, for a sentence with a link or bold words inside it. The parts
 * are dropped in where their `{name}` stands, which may be a different place
 * in an Urdu sentence than in the English one.
 */
export function rich(english: string, parts: Record<string, ReactNode>): ReactNode {
  const words = inUrdu() ? (urdu![english] ?? english) : english;
  return words.split(/(\{\w+\})/).map((piece, index) => {
    const name = /^\{(\w+)\}$/.exec(piece)?.[1];
    return <Fragment key={index}>{name && name in parts ? parts[name] : piece}</Fragment>;
  });
}

/** A screen calls this to be redrawn when the language changes. It returns the language. */
export function useLang(): Lang {
  return useSyncExternalStore(subscribe, currentLang, currentLang);
}

/** The usual way for a screen to get its words: const t = useT(). */
export function useT(): typeof t {
  useLang();
  return t;
}

/** True when a server message or other text has an Urdu version. */
export const hasUrdu = (english: string): boolean => Boolean(urdu && english in urdu);

// ------------------------------------------------- Which screens are in Urdu

// Every screen is in Urdu now. A screen added later, and not translated yet,
// keeps its English words and its left-to-right layout, with one line in
// Urdu saying so. This list is the screens that are done. Add an address
// here when its screen (and everything drawn on it) uses t().
const URDU_PAGES = new Set(['/', '/donate', '/login', '/register', '/recover', '/set-password', '/account', '/appeals', '/appeals/mine', '/appeals/new', '/leaderboard', '/register/google', '/map', '/drives', '/drives/host', '/drives/mine', '/dashboard', '/donors', '/donors/new', '/stock', '/requests', '/requests/new', '/desk', '/forecast', '/drives/manage', '/appeals/manage', '/gifts/till', '/alerts/new', '/thalassaemia/new', '/appointments', '/appointments/new', '/rides', '/rides/new', '/gifts', '/alerts', '/thalassaemia', '/payments', '/admin', '/admin/accounts', '/admin/accounts/new', '/admin/hospitals', '/admin/settings', '/activity']);
// Addresses with a changing part, such as the page of one appeal. ("/appeals/manage" is a staff screen, still in English.)
const URDU_PAGE_SHAPES = [/^\/appeals\/(?!manage$)[^/]+$/, /^\/invite\/[^/]+$/, /^\/drives\/(?!manage$)[^/]+$/, /^\/donors\/[^/]+$/, /^\/stock\/[^/]+$/, /^\/requests\/[^/]+$/, /^\/rides\/[^/]+$/, /^\/alerts\/[^/]+$/, /^\/thalassaemia\/[^/]+$/, /^\/payments\/[^/]+$/, /^\/admin\/accounts\/[^/]+$/];
// Screens that only a donor can open.
const URDU_PAGES_FOR_DONORS = new Set(['/card', '/rewards', '/family', '/community']);
const URDU_PAGE_SHAPES_FOR_DONORS: RegExp[] = [];

export function isUrduReady(pathname: string, role?: string | null): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return URDU_PAGES.has(path) || URDU_PAGE_SHAPES.some((shape) => shape.test(path)) || (role === 'DONOR' && (URDU_PAGES_FOR_DONORS.has(path) || URDU_PAGE_SHAPES_FOR_DONORS.some((shape) => shape.test(path))));
}

/**
 * What to put on the main part of a page. When Urdu is chosen but this
 * screen is still in English, the content is marked as English and laid out
 * left to right, so its sentences and tables do not come out mirrored.
 */
export function contentLanguage(): { lang?: 'en'; dir?: 'ltr' } {
  return lang === 'ur' && !screenReady ? { lang: 'en', dir: 'ltr' } : {};
}

/** Called by App.tsx while it draws: which screen is on show, and for whom. */
export function noteScreen(pathname: string, role?: string | null): void {
  screenReady = isUrduReady(pathname, role);
}

/** For the "Page not found" screen, which has Urdu words but no address of its own to put in the list. */
export function noteScreenIsReady(): void {
  screenReady = true;
}

/** One line, in Urdu, on a screen that is still in English. */
export function EnglishOnlyNote() {
  const now = useLang();
  if (now !== 'ur' || screenReady) return null;
  return (
    <p lang="ur" dir="rtl" className="mb-4 rounded-lg bg-slate-100 px-4 py-2 text-sm text-slate-700">
      {tc('This screen is in English for now. Urdu is on its way.')}
    </p>
  );
}

// ------------------------------------------------------------- The switch

/**
 * The button that changes the language. It shows the name of the OTHER
 * language, written in that language, which is what someone who cannot read
 * the current one will recognise.
 */
export function LanguageSwitch({ className = '' }: { className?: string }) {
  const now = useLang();
  const toUrdu = now === 'en';
  return (
    <button
      type="button"
      onClick={() => void setLang(toUrdu ? 'ur' : 'en')}
      // The Urdu name is drawn with the device's own typeface here, so the large Urdu typeface is not downloaded just for this one word.
      lang={toUrdu ? 'ur' : 'en'}
      aria-label={toUrdu ? 'اردو (Urdu)' : 'English (انگریزی)'}
      className={`language-switch inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-800 hover:bg-slate-100 ${className}`}
    >
      <Languages className="h-4 w-4" aria-hidden="true" />
      {toUrdu ? 'اردو' : 'English'}
    </button>
  );
}

/**
 * Marks words that are kept in a list and translated later, where they are
 * shown: { label: msg('Donors') } ... t(item.label). It changes nothing. It
 * is there so that the check in i18n.test.ts can find the words and make
 * sure they have an Urdu version.
 */
export const msg = (english: string): string => english;
