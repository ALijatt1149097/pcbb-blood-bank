// The foot of every public page: what PCBB is, in a sentence, and every link
// a visitor might be looking for when they reach the bottom.
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth';
import { FULL_NAME, SHORT_NAME } from '../../lib/brand';
import { Container } from './parts';
import { DONOR_GUIDE, HOME_SECTIONS, MORE_PAGES, type PublicPage } from './SiteHeader';

const footerLink = 'inline-flex min-h-9 items-center text-slate-700 underline-offset-4 hover:text-brand-700 hover:underline';
const columnTitle = 'text-sm font-semibold uppercase tracking-widest text-slate-950';

/** `page` says which public page the footer is on: from the donor guide, the platform links lead back to the home page. */
export function SiteFooter({ page = 'home' }: { page?: PublicPage }) {
  const { user } = useAuth();
  return (
    <footer className="border-t border-slate-200 bg-slate-50">
      <Container className="grid gap-10 py-12 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.7fr)_repeat(3,minmax(0,1fr))]">
        <div className="max-w-sm sm:col-span-2 lg:col-span-1">
          <p className="flex items-center gap-2.5 font-display text-xl font-extrabold tracking-tight text-slate-950">
            <img src="/drop.svg" alt="" className="h-8 w-8" />
            {FULL_NAME}
          </p>
          <p className="mt-3 text-sm leading-relaxed text-slate-700">
            {SHORT_NAME} is a blood bank management platform that links donors, the blood bank and hospitals. It was
            built as a university project.
          </p>
        </div>

        <nav aria-label="Platform">
          <h2 className={columnTitle}>Platform</h2>
          <ul className="mt-3 text-sm">
            {HOME_SECTIONS.map((section) => (
              <li key={section.id}>
                {page === 'home' ? (
                  <a href={`#${section.id}`} className={footerLink}>
                    {section.label}
                  </a>
                ) : (
                  <Link to={`/#${section.id}`} className={footerLink}>
                    {section.label}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </nav>

        <nav aria-label="For donors">
          <h2 className={columnTitle}>For donors</h2>
          <ul className="mt-3 text-sm">
            <li>
              <Link to={DONOR_GUIDE.path} className={footerLink} aria-current={page === 'guide' ? 'page' : undefined}>
                {DONOR_GUIDE.label}
              </Link>
            </li>
            {MORE_PAGES.map((more) => (
              <li key={more.key}>
                <Link to={more.path} className={footerLink} aria-current={page === more.key ? 'page' : undefined}>
                  {more.label}
                </Link>
              </li>
            ))}
            {!user && (
              <li>
                <Link to="/register" className={footerLink}>
                  Become a donor
                </Link>
              </li>
            )}
            <li>
              <Link to="/recover" className={footerLink}>
                Forgot password or login ID
              </Link>
            </li>
          </ul>
        </nav>

        <nav aria-label="Your account">
          <h2 className={columnTitle}>Your account</h2>
          <ul className="mt-3 text-sm">
            {user ? (
              <>
                <li>
                  <Link to="/dashboard" className={footerLink}>
                    Open your dashboard
                  </Link>
                </li>
                <li>
                  <Link to="/account" className={footerLink}>
                    My account
                  </Link>
                </li>
              </>
            ) : (
              <>
                <li>
                  <Link to="/login" className={footerLink}>
                    Sign in
                  </Link>
                </li>
                <li>
                  <Link to="/register" className={footerLink}>
                    Create an account
                  </Link>
                </li>
              </>
            )}
          </ul>
        </nav>
      </Container>
      <div className="border-t border-slate-200">
        <Container className="flex flex-col gap-1 py-5 text-sm text-slate-600 md:flex-row md:justify-between md:gap-8">
          <p>
            © {new Date().getFullYear()} {SHORT_NAME}. A demonstration system: the organisation, people and records are all made up.
          </p>
          <p>{SHORT_NAME} cannot supply blood. In an emergency, go to your nearest hospital.</p>
        </Container>
      </div>
    </footer>
  );
}
