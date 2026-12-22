// The public home page: an overview of the platform and the ways in. Anyone
// can open it, signed in or not. It shows no records: those are for people
// who have signed in. Each part of the page lives in components/home; this
// file only puts them in order.
import { useAuth } from '../auth';
import { Hero } from '../components/home/Hero';
import { PublicShell } from '../components/home/PublicShell';
import {
  ClosingInvitation, HowItWorks, Platform, Questions, QuickStart, Reliability, Safeguards, TrustStrip, WhoItIsFor,
} from '../components/home/sections';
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
    <PublicShell page="home">
      <Hero summary={summary} />
      <TrustStrip />
      <Platform />
      <WhoItIsFor />
      <HowItWorks rules={rules} />
      <Safeguards />
      <Reliability />
      {/* Someone who is signed in already has their own way in: the dashboard. */}
      {!user && <QuickStart />}
      <Questions rules={rules} />
      <ClosingInvitation />
    </PublicShell>
  );
}
