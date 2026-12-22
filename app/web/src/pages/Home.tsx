// The public home page: what PCBB is, who it is for, and the ways in.
// Anyone can open it, signed in or not. Each part of the page lives in
// components/home; this file only puts them in order.
import { useAuth } from '../auth';
import { Hero } from '../components/home/Hero';
import { LiveFigures } from '../components/home/LiveFigures';
import { ClosingInvitation, HowItWorks, Questions, QuickStart, Safeguards, Tools, WhatItDoes } from '../components/home/sections';
import { SiteFooter } from '../components/home/SiteFooter';
import { SiteHeader } from '../components/home/SiteHeader';
import { DEFAULT_RULES } from '../lib/eligibility';
import { useDocumentTitle, usePublicSummary } from '../lib/hooks';

export function Home() {
  useDocumentTitle();
  const { user } = useAuth();
  // Live totals and the donation rules, from the server. Until they arrive
  // (or if they cannot be loaded) the page shows the standard rules.
  const summary = usePublicSummary();
  const rules = summary.data?.rules ?? DEFAULT_RULES;

  return (
    <div className="bg-white">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-3 focus:font-semibold focus:shadow-lg"
      >
        Skip to content
      </a>
      {/* Said first and plainly, so nobody mistakes the demo for a real service. */}
      <aside aria-label="Demo notice" className="bg-slate-900 px-4 py-2 text-center text-sm text-slate-100">
        <strong className="font-semibold">Demo system</strong> for a university project. All people and records are made up.
      </aside>
      <SiteHeader />
      <main id="main" tabIndex={-1} className="outline-none">
        <Hero rules={rules} />
        <LiveFigures summary={summary} />
        {/* Someone who is signed in already has their own way in: the dashboard. */}
        {user ? <div className="h-16 sm:h-20" /> : <QuickStart />}
        <WhatItDoes />
        <HowItWorks rules={rules} />
        <Tools rules={rules} />
        <Safeguards />
        <Questions rules={rules} />
        <ClosingInvitation />
      </main>
      <SiteFooter />
    </div>
  );
}
