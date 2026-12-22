// What every public page shares: the way to skip to the content, the notice
// that this is a demonstration, the bar at the top and the footer. A page
// puts its own content inside.
import type { ReactNode } from 'react';
import { contentLanguage, EnglishOnlyNote, tc } from '../../lib/i18n';
import { Container } from './parts';
import { SiteFooter } from './SiteFooter';
import { SiteHeader, type PublicPage } from './SiteHeader';

/** `page` says which public page this is, so the menus can mark where the visitor is. */
export function PublicShell({ page, children }: { page: PublicPage; children: ReactNode }) {
  return (
    <div className="bg-white">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-3 focus:font-semibold focus:shadow-lg"
      >
        {tc('Skip to content')}
      </a>
      {/* Said first and plainly, so nobody mistakes the demonstration for a real service. */}
      <aside aria-label={tc('Demo notice')} className="fixed-colours bg-slate-950 px-4 py-1.5 text-center text-sm text-slate-200">
        <strong className="font-semibold text-white">{tc('Demo system.')}</strong> {tc('The organisation, people and records are all made up.')}
      </aside>
      <SiteHeader page={page} />
      <main id="main" tabIndex={-1} className="outline-none" {...contentLanguage()}>
        <Container className="pt-4 empty:hidden">
          <EnglishOnlyNote />
        </Container>
        {children}
      </main>
      <SiteFooter page={page} />
    </div>
  );
}
