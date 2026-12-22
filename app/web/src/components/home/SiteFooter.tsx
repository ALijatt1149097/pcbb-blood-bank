// The foot of every public page: the name, one row of links, and the plain
// statement that this is a demonstration.
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth';
import { FULL_NAME, SHORT_NAME } from '../../lib/brand';
import { tc } from '../../lib/i18n';
import { Container } from './parts';
import { APPEALS, DONOR_GUIDE, HOME_SECTIONS, LEADERBOARD, MORE_PAGES, type PublicPage } from './SiteHeader';

const footerLink = 'inline-flex min-h-11 items-center text-slate-700 underline-offset-4 hover:text-brand-700 hover:underline';

/** `page` says which public page the footer is on: from another page, the links to parts of the home page lead back to it. */
export function SiteFooter({ page = 'home' }: { page?: PublicPage }) {
  const { user } = useAuth();
  return (
    <footer className="border-t border-slate-200 bg-white">
      <Container className="flex flex-col gap-6 py-10 lg:flex-row lg:items-center lg:justify-between">
        <p className="flex shrink-0 items-center gap-2.5 font-display text-xl font-extrabold tracking-tight text-slate-950">
          <img src="/drop.svg" alt="" className="h-8 w-8" />
          {tc(FULL_NAME)}
        </p>

        <nav aria-label={tc('Footer')}>
          <ul className="flex flex-wrap gap-x-6 text-sm font-medium">
            {HOME_SECTIONS.map((section) => (
              <li key={section.id}>
                {page === 'home' ? (
                  <a href={`#${section.id}`} className={footerLink}>
                    {tc(section.label)}
                  </a>
                ) : (
                  <Link to={`/#${section.id}`} className={footerLink}>
                    {tc(section.label)}
                  </Link>
                )}
              </li>
            ))}
            <li>
              <Link to={APPEALS.path} className={footerLink} aria-current={page === 'appeals' ? 'page' : undefined}>
                {tc(APPEALS.label)}
              </Link>
            </li>
            <li>
              <Link to={DONOR_GUIDE.path} className={footerLink} aria-current={page === 'guide' ? 'page' : undefined}>
                {tc(DONOR_GUIDE.label)}
              </Link>
            </li>
            {MORE_PAGES.map((more) => (
              <li key={more.key}>
                <Link to={more.path} className={footerLink} aria-current={page === more.key ? 'page' : undefined}>
                  {tc(more.label)}
                </Link>
              </li>
            ))}
            <li>
              <Link to={LEADERBOARD.path} className={footerLink} aria-current={page === 'leaderboard' ? 'page' : undefined}>
                {tc('University leaderboard')}
              </Link>
            </li>
            {user ? (
              <li>
                <Link to="/dashboard" className={footerLink}>
                  {tc('Dashboard')}
                </Link>
              </li>
            ) : (
              <>
                <li>
                  <Link to="/login" className={footerLink}>
                    {tc('Sign in')}
                  </Link>
                </li>
                <li>
                  <Link to="/register" className={footerLink}>
                    {tc('Create account')}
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
            © {new Date().getFullYear()} {SHORT_NAME}. {tc('A demonstration: the organisation, people and records are all made up.')}
          </p>
          <p>
            {tc('PCBB cannot supply blood. In an emergency, go to your nearest hospital.')}{' '}
            <Link to="/privacy" className="underline underline-offset-4 hover:text-brand-700">
              {tc('Privacy')}
            </Link>
          </p>
        </Container>
      </div>
    </footer>
  );
}
