// The bar at the top of the public pages: the logo, the parts of the home
// page, the donor guide, and the way in (sign in and create an account, or
// the dashboard for someone who is already signed in). It stays in view
// while the page scrolls.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { LayoutDashboard, Menu, X } from 'lucide-react';
import { useAuth } from '../../auth';
import { FULL_NAME, SHORT_NAME } from '../../lib/brand';
import { useActiveSection } from '../../lib/hooks';
import { ThemeSwitch } from '../ThemeSwitch';
import { LanguageSwitch, msg, tc } from '../../lib/i18n';
import { ButtonLink } from '../ui';

/**
 * The parts of the home page, in the order they appear. The top bar, the
 * phone menu and the footer all use this list. `inTopBar: false` keeps a
 * part out of the top bar on laptops, where room is short.
 */
export const HOME_SECTIONS = [
  { id: 'platform', label: msg('Platform'), inTopBar: true },
  { id: 'how', label: msg('How it works'), inTopBar: true },
  { id: 'security', label: msg('Security'), inTopBar: true },
  { id: 'faq', label: msg('Questions'), inTopBar: false },
] as const;

/** The public board of blood appeals. */
export const APPEALS = { path: '/appeals', label: msg('Blood appeals') } as const;

/** The public page with the two donor tools. */
export const DONOR_GUIDE = { path: '/donate', label: msg('Donor guide') } as const;
/** The public ranking of universities by the blood their donors gave. */
export const LEADERBOARD = { path: '/leaderboard', label: msg('Leaderboard') } as const;

/** The public pages that have a place in the menus, after the donor guide. */
export const MORE_PAGES = [
  { key: 'drives', path: '/drives', label: msg('Blood drives') },
  { key: 'map', path: '/map', label: msg('Map') },
] as const;

/** Which public page a bar or footer is on. 'other' is a page that has no entry in the menus. */
export type PublicPage = 'home' | 'guide' | 'appeals' | 'leaderboard' | 'other' | (typeof MORE_PAGES)[number]['key'];

const SECTION_IDS = HOME_SECTIONS.map((s) => s.id);
const NO_SECTIONS: readonly string[] = [];

interface MenuItem {
  key: string;
  label: string;
  /** "#platform" stays on this page. Anything else is another screen. */
  href: string;
  current?: 'location' | 'page';
  inTopBar: boolean;
}

/** `page` says which public page the bar is on, so it can mark where the visitor is. */
export function SiteHeader({ page = 'home' }: { page?: PublicPage }) {
  const { user } = useAuth();
  const active = useActiveSection(page === 'home' ? SECTION_IDS : NO_SECTIONS);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);

  // Escape closes the phone menu and puts the keyboard back on its button.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMenuOpen(false);
      menuButton.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const items: MenuItem[] = [
    ...HOME_SECTIONS.map((section) => ({
      key: section.id,
      label: section.label,
      // From the other pages, these lead back to the home page and on to the part.
      href: page === 'home' ? `#${section.id}` : `/#${section.id}`,
      current: page === 'home' && active === section.id ? ('location' as const) : undefined,
      inTopBar: section.inTopBar,
    })),
    { key: 'appeals', label: APPEALS.label, href: APPEALS.path, current: page === 'appeals' ? ('page' as const) : undefined, inTopBar: true },
    { key: 'guide', label: DONOR_GUIDE.label, href: DONOR_GUIDE.path, current: page === 'guide' ? ('page' as const) : undefined, inTopBar: true },
    ...MORE_PAGES.map((more) => ({ key: more.key, label: more.label, href: more.path, current: page === more.key ? ('page' as const) : undefined, inTopBar: true })),
    // In the phone menu and the footer. The top bar on laptops is full.
    { key: 'leaderboard', label: LEADERBOARD.label, href: LEADERBOARD.path, current: page === 'leaderboard' ? ('page' as const) : undefined, inTopBar: false },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4">
        {/*
          The short name is the logo. From tablet width up the full name sits
          under it. A screen reader hears the words that are shown, then
          "home", so what is heard always starts with what is seen.
        */}
        <Link to="/" className="flex items-center gap-2.5 rounded-lg">
          <img src="/drop.svg" alt="" className="h-8 w-8" />
          <span className="flex flex-col leading-none">
            <span className="font-display text-xl font-extrabold tracking-tight text-slate-950">{SHORT_NAME}</span>{' '}
            {/* On a small laptop the menu needs the room, so the full name steps aside there. */}
            <span className="ur-tight mt-1 hidden whitespace-nowrap text-xs font-medium text-slate-600 sm:block lg:hidden xl:block">{tc(FULL_NAME)}</span>
            <span className="sr-only">{tc(', home')}</span>
          </span>
        </Link>

        <nav aria-label={tc('Main')} className="ms-2 hidden lg:block">
          <ul className="flex items-center">
            {items
              .filter((item) => item.inTopBar)
              .map((item) => (
                <li key={item.key}>
                  <MenuLink
                    item={item}
                    className={`inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-2.5 text-sm font-medium transition-colors xl:px-3 ${
                      item.current ? 'bg-brand-50 text-brand-800' : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                    }`}
                  />
                </li>
              ))}
          </ul>
        </nav>

        <div className="ms-auto flex items-center gap-2">
          <LanguageSwitch />
          {/* On a small phone the bar is full, so the switch moves into the menu. */}
          <ThemeSwitch className="max-[26rem]:hidden" />
          {user ? (
            <ButtonLink to="/dashboard">
              <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
              {/* On a phone the picture alone fits beside the language switch. */}
              <span className="max-sm:sr-only">{tc('Open dashboard')}</span>
            </ButtonLink>
          ) : (
            <>
              <ButtonLink to="/login" variant="secondary">
                {tc('Sign in')}
              </ButtonLink>
              {/* On a phone there is room for one button here. The other is in the menu. */}
              <span className="hidden sm:inline-flex">
                <ButtonLink to="/register">{tc('Create account')}</ButtonLink>
              </span>
            </>
          )}
          <button
            ref={menuButton}
            type="button"
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-slate-300 text-slate-800 hover:bg-slate-100 lg:hidden"
            aria-expanded={menuOpen}
            aria-controls="site-menu"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            {menuOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
            <span className="sr-only">{menuOpen ? tc('Close menu') : tc('Open menu')}</span>
          </button>
        </div>
      </div>

      {/* The phone and tablet menu. On wide screens the links above are used instead. */}
      <div id="site-menu" hidden={!menuOpen} className="border-t border-slate-200 bg-white lg:hidden">
        <nav aria-label={tc('Main')} className="mx-auto max-w-6xl px-4 py-3">
          <ul>
            {items.map((item) => (
              <li key={item.key}>
                <MenuLink
                  item={item}
                  onClick={() => setMenuOpen(false)}
                  className={`flex min-h-12 items-center rounded-lg px-3 text-base font-medium hover:bg-slate-100 ${
                    item.current === 'page' ? 'bg-brand-50 text-brand-800' : 'text-slate-800'
                  }`}
                />
              </li>
            ))}
          </ul>
          <div className="mt-3 border-t border-slate-200 pt-3 min-[26rem]:hidden">
            <ThemeSwitch withWords />
          </div>
          {!user && (
            <div className="mt-3 border-t border-slate-200 pt-3 sm:hidden">
              <ButtonLink to="/register" size="lg" className="w-full">
                {tc('Create account')}
              </ButtonLink>
            </div>
          )}
        </nav>
      </div>
    </header>
  );
}

/** A link to a part of this page is a plain link, so the browser scrolls to it. A link to another screen goes through the router. */
function MenuLink({ item, className, onClick }: { item: MenuItem; className: string; onClick?: () => void }) {
  if (item.href.startsWith('#')) {
    return (
      <a href={item.href} aria-current={item.current} className={className} onClick={onClick}>
        {tc(item.label)}
      </a>
    );
  }
  return (
    <Link to={item.href} aria-current={item.current} className={className} onClick={onClick}>
      {tc(item.label)}
    </Link>
  );
}
