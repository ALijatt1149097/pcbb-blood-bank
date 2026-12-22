// The bar at the top of the home page: the logo, the parts of the page, and
// the way in (sign in and create an account, or the dashboard for someone
// who is already signed in). It stays in view while the page scrolls.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { LayoutDashboard, Menu, X } from 'lucide-react';
import { useAuth } from '../../auth';
import { useActiveSection } from '../../lib/hooks';
import { ButtonLink } from '../ui';

/** The parts of the home page, in the order they appear. The menu and the footer both use this list. */
export const HOME_SECTIONS = [
  { id: 'what', label: 'What it does' },
  { id: 'how', label: 'How it works' },
  { id: 'check', label: 'Can I donate?' },
  { id: 'privacy', label: 'Your data' },
  { id: 'faq', label: 'Questions' },
] as const;

const SECTION_IDS = HOME_SECTIONS.map((s) => s.id);

export function SiteHeader() {
  const { user } = useAuth();
  const active = useActiveSection(SECTION_IDS);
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

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4">
        <Link to="/" className="flex items-center gap-2 rounded-lg font-display text-xl font-extrabold tracking-tight text-slate-950" aria-label="PCBB Blood Bank, home">
          <img src="/drop.svg" alt="" className="h-7 w-7" />
          PCBB
        </Link>

        <nav aria-label="On this page" className="ml-4 hidden lg:block">
          <ul className="flex items-center gap-1">
            {HOME_SECTIONS.map((section) => {
              const current = active === section.id;
              return (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    aria-current={current ? 'location' : undefined}
                    className={`inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium transition-colors ${
                      current ? 'bg-brand-50 text-brand-800' : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                    }`}
                  >
                    {section.label}
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="ml-auto flex items-center gap-2">
          {user ? (
            <ButtonLink to="/dashboard">
              <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
              Open dashboard
            </ButtonLink>
          ) : (
            <>
              <ButtonLink to="/login" variant="secondary">
                Sign in
              </ButtonLink>
              {/* On a phone there is room for one button here. The other is in the menu. */}
              <span className="hidden sm:inline-flex">
                <ButtonLink to="/register">Create account</ButtonLink>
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
            <span className="sr-only">{menuOpen ? 'Close menu' : 'Open menu'}</span>
          </button>
        </div>
      </div>

      {/* The phone and tablet menu. On wide screens the links above are used instead. */}
      <div id="site-menu" hidden={!menuOpen} className="border-t border-slate-200 bg-white lg:hidden">
        <nav aria-label="On this page" className="mx-auto max-w-6xl px-4 py-3">
          <ul>
            {HOME_SECTIONS.map((section) => (
              <li key={section.id}>
                <a
                  href={`#${section.id}`}
                  onClick={() => setMenuOpen(false)}
                  className="flex min-h-12 items-center rounded-lg px-3 text-base font-medium text-slate-800 hover:bg-slate-100"
                >
                  {section.label}
                </a>
              </li>
            ))}
          </ul>
          {!user && (
            <div className="mt-3 border-t border-slate-200 pt-3 sm:hidden">
              <ButtonLink to="/register" size="lg" className="w-full">
                Create account
              </ButtonLink>
            </div>
          )}
        </nav>
      </div>
    </header>
  );
}
