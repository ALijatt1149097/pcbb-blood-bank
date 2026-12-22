// The first thing a visitor sees: what PCBB is in one sentence, the two ways
// in, and an example of the record a donor gets.
import { ArrowRight, BadgeCheck, CalendarCheck, Check, Droplet, LayoutDashboard, Lock } from 'lucide-react';
import { useAuth } from '../../auth';
import { addDays, type DonationRules } from '../../lib/eligibility';
import { formatDate, today } from '../../lib/format';
import { ButtonLink } from '../ui';
import { BloodDrop, Container } from './parts';

const PROMISES = ['Identity checked with NADRA', 'Details encrypted', 'One account per CNIC'];

export function Hero({ rules }: { rules: DonationRules }) {
  const { user } = useAuth();
  return (
    <section aria-labelledby="hero-title" className="hero-backdrop relative isolate overflow-hidden">
      <div className="hero-dots pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />
      <Container className="grid items-center gap-12 pb-28 pt-12 sm:pt-16 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)] lg:gap-12 lg:pb-32 lg:pt-20 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-white/80 px-3 py-1 text-sm font-semibold text-brand-800">
            <Droplet className="h-4 w-4 fill-brand-600 text-brand-600" aria-hidden="true" />
            Blood bank management system
          </p>
          <h1
            id="hero-title"
            className="mt-5 font-display text-[2.5rem] font-extrabold leading-[1.05] tracking-tight text-slate-950 sm:text-5xl lg:text-[2.75rem] xl:text-5xl"
          >
            {/* One sentence per line, so the two halves of the promise read as a pair. */}
            <span className="block text-balance">Every donor verified.</span>{' '}
            <span className="block text-balance text-brand-700">Every donation on record.</span>
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-slate-700">
            PCBB links donors, the central blood bank and hospitals in one system. Create a donor account with your
            CNIC card, keep your donation history in one place, and see the first day you can give again.
          </p>

          <div className="mt-8 flex flex-wrap gap-3">
            {user ? (
              <ButtonLink to="/dashboard" size="lg">
                <LayoutDashboard className="h-5 w-5" aria-hidden="true" />
                Open your dashboard
              </ButtonLink>
            ) : (
              <>
                <ButtonLink to="/register" size="lg">
                  Become a donor
                  <ArrowRight className="h-5 w-5" aria-hidden="true" />
                </ButtonLink>
                <ButtonLink to="/login" size="lg" variant="secondary">
                  Sign in
                </ButtonLink>
              </>
            )}
          </div>
          {user && (
            <p className="mt-3 text-sm text-slate-700">
              You are signed in as <strong>{user.fullName}</strong>.
            </p>
          )}

          <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm font-medium text-slate-700">
            {PROMISES.map((promise) => (
              <li key={promise} className="flex items-center gap-2">
                <span className="grid h-5 w-5 place-items-center rounded-full bg-green-100 text-green-800">
                  <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden="true" />
                </span>
                {promise}
              </li>
            ))}
          </ul>
        </div>

        <ExampleRecord rules={rules} />
      </Container>
    </section>
  );
}

/**
 * A picture of a donor's record, built from the same parts as the real
 * screen. The dates are worked out from today and the real waiting rule, so
 * the example is never out of date. The person is made up.
 */
function ExampleRecord({ rules }: { rules: DonationRules }) {
  const wait = rules.daysBetweenDonations;
  const daysSince = Math.round(wait * 0.73);
  const lastDonation = addDays(today(), -daysSince);
  const nextDonation = addDays(lastDonation, wait);

  return (
    <figure className="relative mx-auto w-full max-w-md lg:mr-0">
      {/* Everything in the picture is decoration for screen readers: the caption says what it is. */}
      <div aria-hidden="true">
        <div className="absolute -inset-3 -z-10 rotate-2 rounded-[2rem] bg-linear-to-br from-brand-200/80 via-brand-100/70 to-white" />
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-brand-950/15">
          <div className="flex items-start gap-4 p-5 pt-7">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-slate-900 text-sm font-semibold text-white">AK</span>
            <div className="min-w-0 flex-1">
              <p className="font-display text-lg font-bold leading-tight text-slate-950">Ayesha Khan</p>
              <p className="text-sm text-slate-600">Donor, Lahore</p>
              <p className="mt-2 inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 text-xs font-semibold text-green-800 ring-1 ring-green-200">
                <BadgeCheck className="h-3.5 w-3.5" />
                Verified with NADRA
              </p>
            </div>
            <BloodDrop group="O+" />
          </div>

          <dl className="divide-y divide-slate-100 border-y border-slate-200 px-5 text-sm">
            {[
              ['CNIC', '35202-*******-4'],
              ['Donations given', '4'],
              ['Last donation', formatDate(lastDonation)],
            ].map(([label, value]) => (
              <div key={label} className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-slate-600">{label}</dt>
                <dd className="font-semibold tabular-nums text-slate-900">{value}</dd>
              </div>
            ))}
          </dl>

          <div className="p-5">
            <div className="flex items-baseline justify-between gap-4 text-sm">
              <span className="font-semibold text-slate-900">Next donation</span>
              <span className="tabular-nums text-slate-600">
                Day {daysSince} of {wait}
              </span>
            </div>
            <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-brand-600" style={{ width: `${(daysSince / wait) * 100}%` }} />
            </div>
            <p className="mt-3 flex items-center gap-2 text-sm text-slate-700">
              <CalendarCheck className="h-4 w-4 text-brand-700" />
              Can give again from <strong className="text-slate-950">{formatDate(nextDonation)}</strong>
            </p>
          </div>
        </div>

        <p className="absolute -top-4 left-5 hidden items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-md sm:flex">
          <Lock className="h-3.5 w-3.5 text-brand-700" />
          CNIC stored encrypted
        </p>
      </div>
      <figcaption className="mt-5 text-center text-sm text-slate-600">
        An example donor record. Every person in PCBB is made up.
      </figcaption>
    </figure>
  );
}
