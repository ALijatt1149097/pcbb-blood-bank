// What every public page shares: the way to skip to the content, the notice
// that this is a demonstration, the bar at the top and the footer. A page
// puts its own content inside.
import type { ReactNode } from 'react';
import { SiteFooter } from './SiteFooter';
import { SiteHeader } from './SiteHeader';

/** `page` says which public page this is, so the menus can mark where the visitor is. */
export function PublicShell({ page, children }: { page: 'home' | 'guide' | 'appeals'; children: ReactNode }) {
  return (
    <div className="bg-white">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-3 focus:font-semibold focus:shadow-lg"
      >
        Skip to content
      </a>
      {/* Said first and plainly, so nobody mistakes the demonstration for a real service. */}
      <aside aria-label="Demo notice" className="bg-slate-900 px-4 py-1.5 text-center text-sm text-slate-100">
        <strong className="font-semibold">Demo system</strong> for a university project. The organisation, people and records
        are all made up.
      </aside>
      <SiteHeader page={page} />
      <main id="main" tabIndex={-1} className="outline-none">
        {children}
      </main>
      <SiteFooter page={page} />
    </div>
  );
}
