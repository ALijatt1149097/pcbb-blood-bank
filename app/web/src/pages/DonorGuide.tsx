// The donor guide: the rules for giving blood, and two quick tools a person
// can use at home before they come in. It is public, and nothing typed into
// it leaves the visitor's browser.
import { ArrowRight, CalendarClock, Droplets, HeartPulse, UserRound, type LucideIcon } from 'lucide-react';
import { useAuth } from '../auth';
import { CompatibilityExplorer } from '../components/home/CompatibilityExplorer';
import { EligibilityCheck } from '../components/home/EligibilityCheck';
import { Container, SectionHeading } from '../components/home/parts';
import { PublicShell } from '../components/home/PublicShell';
import { ClosingInvitation } from '../components/home/sections';
import { ButtonLink } from '../components/ui';
import { asWeeks, DEFAULT_RULES, type DonationRules } from '../lib/eligibility';
import { useDocumentTitle, usePublicSummary } from '../lib/hooks';

/** The four rules as short facts. The numbers come from the server, so they always match what staff apply. */
function ruleFacts(rules: DonationRules): { icon: LucideIcon; label: string; value: string; note: string }[] {
  return [
    { icon: UserRound, label: 'Age', value: `${rules.minAge} to ${rules.maxAge - 1}`, note: 'in whole years' },
    { icon: CalendarClock, label: 'Between donations', value: asWeeks(rules.daysBetweenDonations), note: `${rules.daysBetweenDonations} days, for whole blood` },
    { icon: HeartPulse, label: 'Haemoglobin', value: `${rules.minHemoglobin} g/dL`, note: 'or more, measured on the day' },
    { icon: Droplets, label: 'A usual donation', value: `${rules.usualVolumeMl} mL`, note: 'of whole blood' },
  ];
}

export function DonorGuide() {
  useDocumentTitle('Donor guide');
  const { user } = useAuth();
  const summary = usePublicSummary();
  const rules = summary.data?.rules ?? DEFAULT_RULES;

  return (
    <PublicShell page="guide">
      <section aria-labelledby="guide-title" className="hero-backdrop relative isolate overflow-hidden border-b border-slate-200">
        <div className="hero-dots pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />
        <Container className="py-14 sm:py-20">
          <p className="text-sm font-semibold uppercase tracking-widest text-brand-700">Donor guide</p>
          <h1 id="guide-title" className="mt-2 max-w-3xl text-balance font-display text-4xl font-extrabold leading-tight tracking-tight text-slate-950 sm:text-5xl">
            Before you give blood
          </h1>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-slate-700">
            The rules PCBB applies to every donation, and two quick checks you can do from home. No account is needed,
            and nothing you type here leaves your device.
          </p>

          <dl className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {ruleFacts(rules).map(({ icon: Icon, label, value, note }) => (
              <div key={label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <dt className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                  <Icon className="h-4 w-4 text-brand-700" aria-hidden="true" />
                  {label}
                </dt>
                <dd>
                  <span className="mt-2 block font-display text-3xl font-extrabold tracking-tight text-slate-950">{value}</span>
                  <span className="mt-1 block text-sm text-slate-600">{note}</span>
                </dd>
              </div>
            ))}
          </dl>
        </Container>
      </section>

      <section aria-labelledby="checks-title" className="py-16 sm:py-20">
        <Container>
          <SectionHeading id="checks-title" label="Check from home" title="Two quick checks before you come in">
            Both work straight away, on this page. The blood bank still checks your haemoglobin and your health on the
            day.
          </SectionHeading>
          <div className="mt-12 grid gap-6 lg:grid-cols-2">
            <EligibilityCheck rules={rules} />
            <CompatibilityExplorer />
          </div>

          {!user && (
            <div className="mt-12 flex flex-wrap items-center gap-x-5 gap-y-3">
              <ButtonLink to="/register" size="lg">
                Become a donor
                <ArrowRight className="h-5 w-5" aria-hidden="true" />
              </ButtonLink>
              <p className="text-slate-700">You need your CNIC card, an email address and a mobile number.</p>
            </div>
          )}
        </Container>
      </section>

      <ClosingInvitation />
    </PublicShell>
  );
}
