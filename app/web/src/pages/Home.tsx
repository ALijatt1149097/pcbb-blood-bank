// The public home page: an overview of the platform and the ways in. Anyone
// can open it, signed in or not. It shows no records: those are for people
// who have signed in. Each part of the page lives in components/home; this
// file only puts them in order.
import { Hero } from '../components/home/Hero';
import { PublicShell } from '../components/home/PublicShell';
import { Doors, HowItWorks, Platform, Questions, Reliability, Safeguards } from '../components/home/sections';
import { DEFAULT_RULES } from '../lib/eligibility';
import { useDocumentTitle, usePublicSummary } from '../lib/hooks';

export function Home() {
  useDocumentTitle();
  // Live totals and the donation rules, from the server. Until they arrive
  // (or if they cannot be loaded) the page shows the standard rules.
  const summary = usePublicSummary();
  const rules = summary.data?.rules ?? DEFAULT_RULES;

  return (
    <PublicShell page="home">
      <Hero summary={summary} />
      <Platform />
      <HowItWorks />
      <Safeguards />
      <Reliability />
      <Questions rules={rules} />
      <Doors />
    </PublicShell>
  );
}
