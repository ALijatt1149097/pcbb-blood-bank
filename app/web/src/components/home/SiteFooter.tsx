// The foot of the home page: what PCBB is, in a sentence, and every link a
// visitor might be looking for when they reach the bottom.
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth';
import { Container } from './parts';
import { HOME_SECTIONS } from './SiteHeader';

const footerLink = 'inline-flex min-h-9 items-center text-slate-700 underline-offset-4 hover:text-brand-700 hover:underline';

export function SiteFooter() {
  const { user } = useAuth();
  return (
    <footer className="border-t border-slate-200 bg-slate-50">
      <Container className="grid gap-10 py-12 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <div className="max-w-sm">
          <p className="flex items-center gap-2 font-display text-xl font-extrabold tracking-tight text-slate-950">
            <img src="/drop.svg" alt="" className="h-7 w-7" />
            PCBB Blood Bank
          </p>
          <p className="mt-3 text-sm leading-relaxed text-slate-700">
            A blood bank management system for donors, the central blood bank and hospitals. Built as a university
            project for four courses: Cloud Computing, Software Engineering, Network Security and Human-Computer
            Interaction.
          </p>
        </div>

        <nav aria-label="Get started">
          <h2 className="text-sm font-semibold uppercase tracking-widest text-slate-950">Get started</h2>
          <ul className="mt-3 text-sm">
            {user ? (
              <li>
                <Link to="/dashboard" className={footerLink}>
                  Open your dashboard
                </Link>
              </li>
            ) : (
              <>
                <li>
                  <Link to="/register" className={footerLink}>
                    Create an account
                  </Link>
                </li>
                <li>
                  <Link to="/login" className={footerLink}>
                    Sign in
                  </Link>
                </li>
                <li>
                  <Link to="/recover" className={footerLink}>
                    Forgot password or login ID
                  </Link>
                </li>
              </>
            )}
          </ul>
        </nav>

        <nav aria-label="Parts of this page">
          <h2 className="text-sm font-semibold uppercase tracking-widest text-slate-950">On this page</h2>
          <ul className="mt-3 text-sm">
            {HOME_SECTIONS.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`} className={footerLink}>
                  {section.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </Container>
      <div className="border-t border-slate-200">
        <Container className="py-5 text-sm text-slate-600">
          Demo system. All people and records are made up. PCBB cannot supply blood: in an emergency, go to your
          nearest hospital.
        </Container>
      </div>
    </footer>
  );
}
