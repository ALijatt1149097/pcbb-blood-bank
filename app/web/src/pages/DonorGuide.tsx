// The donor guide: the rules for giving blood, and two quick tools a person
// can use at home before they come in. It is public, and nothing typed into
// it leaves the visitor's browser.
import { CompatibilityExplorer } from '../components/home/CompatibilityExplorer';
import { EligibilityCheck } from '../components/home/EligibilityCheck';
import { Container, SectionHeading } from '../components/home/parts';
import { PublicShell } from '../components/home/PublicShell';
import { Doors } from '../components/home/sections';
import { asWeeks, DEFAULT_RULES, type DonationRules } from '../lib/eligibility';
import { useDocumentTitle, usePublicSummary } from '../lib/hooks';

/** The four rules as short facts. The numbers come from the server, so they always match what staff apply. */
function ruleFacts(rules: DonationRules): { label: string; value: string }[] {
  return [
    { label: 'Age', value: `${rules.minAge} to ${rules.maxAge - 1}` },
    { label: 'Between donations', value: asWeeks(rules.daysBetweenDonations) },
    { label: 'Haemoglobin', value: `${rules.minHemoglobin} g/dL` },
    { label: 'A usual donation', value: `${rules.usualVolumeMl} mL` },
  ];
}

export function DonorGuide() {
  useDocumentTitle('Donor guide');
  const summary = usePublicSummary();
  const rules = summary.data?.rules ?? DEFAULT_RULES;

  return (
    <PublicShell page="guide">
      <section aria-labelledby="guide-title" className="hero-backdrop">
        <Container className="pb-14 pt-14 sm:pb-16 sm:pt-20">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-brand-700">Donor guide</p>
          <h1 id="guide-title" className="mt-4 font-display text-5xl font-extrabold leading-none tracking-tight text-slate-950 sm:text-7xl">
            Before you give blood
          </h1>
          <p className="mt-6 max-w-xl text-xl leading-relaxed text-slate-700">Four rules, and two quick checks you can do from home.</p>

          {/* The four rules in large type, with no frame around them. */}
          <dl className="mt-12 grid grid-cols-2 border-y border-slate-200 lg:grid-cols-4 lg:divide-x lg:divide-slate-200">
            {ruleFacts(rules).map(({ label, value }) => (
              // The label comes first in the code, as a list of terms needs, and is shown under its figure.
              <div key={label} className="flex flex-col-reverse justify-end py-6 pr-4 sm:py-8 lg:px-8 lg:first:pl-0">
                <dt className="mt-2 text-sm text-slate-700 sm:text-base">{label}</dt>
                <dd className="font-display text-3xl font-extrabold leading-none tracking-tight text-slate-950 sm:text-5xl">{value}</dd>
              </div>
            ))}
          </dl>
        </Container>
      </section>

      <section aria-labelledby="checks-title" className="py-16 sm:py-24">
        <Container>
          <SectionHeading id="checks-title" label="Check from home" title="Two quick checks">
            They run on your own device. Nothing you type here is sent or saved.
          </SectionHeading>
          <div className="mt-12 grid grid-cols-1 gap-6 lg:grid-cols-2">
            <EligibilityCheck rules={rules} />
            <CompatibilityExplorer />
          </div>
        </Container>
      </section>

      <Doors page="guide" />
    </PublicShell>
  );
}
