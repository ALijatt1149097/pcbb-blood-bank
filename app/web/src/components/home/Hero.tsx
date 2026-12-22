// The first thing a visitor sees: what PCBB is in one sentence, the ways in,
// and the platform at a glance with its live totals. Nothing about any one
// person is shown here: records are for people who have signed in.
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowRight, HeartHandshake, Hospital, LayoutDashboard, Syringe, type LucideIcon } from 'lucide-react';
import { useAuth } from '../../auth';
import { FULL_NAME, SHORT_NAME } from '../../lib/brand';
import type { SummaryState } from '../../lib/hooks';
import { buttonClass, ButtonLink } from '../ui';
import { Container } from './parts';

export function Hero({ summary }: { summary: SummaryState }) {
  const { user } = useAuth();
  return (
    <section aria-labelledby="hero-title" className="hero-backdrop relative isolate overflow-hidden">
      <div className="hero-dots pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />
      <Container className="grid items-center gap-12 py-14 sm:py-20 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:gap-14 lg:py-24">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-white/80 px-3 py-1 text-sm font-semibold text-brand-800">
            <span className="h-2 w-2 rounded-full bg-brand-600" aria-hidden="true" />
            Blood bank management platform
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
            {SHORT_NAME}, the {FULL_NAME}, runs on one platform that links donors, the blood bank and hospitals. Identity
            is checked before an account exists, every donation is kept against its donor, and each team sees only what
            its work needs.
          </p>

          <div className="mt-8 flex flex-wrap gap-3">
            {user ? (
              <ButtonLink to="/dashboard" size="lg">
                <LayoutDashboard className="h-5 w-5" aria-hidden="true" />
                Open your dashboard
              </ButtonLink>
            ) : (
              <ButtonLink to="/register" size="lg">
                Become a donor
                <ArrowRight className="h-5 w-5" aria-hidden="true" />
              </ButtonLink>
            )}
            <a href="#platform" className={buttonClass('secondary', 'lg')}>
              Explore the platform
              <ArrowDown className="h-5 w-5" aria-hidden="true" />
            </a>
          </div>
          <p className="mt-4 text-sm text-slate-700">
            {user ? (
              <>
                You are signed in as <strong>{user.fullName}</strong>.
              </>
            ) : (
              <>
                Already registered?{' '}
                <Link to="/login" className="font-semibold text-blue-800 underline">
                  Sign in
                </Link>
              </>
            )}
          </p>
        </div>

        <AtAGlance summary={summary} />
      </Container>
    </section>
  );
}

const FIGURES = [
  { key: 'donors', label: 'donors on the register' },
  { key: 'donations', label: 'donations recorded' },
  { key: 'hospitals', label: 'hospitals connected' },
] as const;

const STAGES: { icon: LucideIcon; label: string }[] = [
  { icon: HeartHandshake, label: 'Donors' },
  { icon: Syringe, label: 'Blood bank' },
  { icon: Hospital, label: 'Hospitals' },
];

/**
 * The platform in one panel: three totals counted from the database by the
 * server, the number of roles, and the path blood takes. The totals are
 * refreshed every minute. If they cannot be loaded the panel says so and the
 * rest of the page carries on.
 */
function AtAGlance({ summary }: { summary: SummaryState }) {
  const tiles = FIGURES.map((figure) => ({ label: figure.label, value: summary.status === 'ready' ? summary.data[figure.key] : null }));
  return (
    <section aria-labelledby="glance-title" className="relative mx-auto w-full max-w-md lg:mr-0">
      <div className="absolute -inset-3 -z-10 rotate-2 rounded-[2rem] bg-linear-to-br from-brand-200/80 via-brand-100/70 to-white" aria-hidden="true" />
      <div className="night-backdrop on-dark overflow-hidden rounded-2xl p-6 text-slate-200 shadow-2xl shadow-brand-950/25 sm:p-7">
        <div className="flex items-center justify-between gap-4">
          <h2 id="glance-title" className="font-display text-lg font-bold text-white">
            {SHORT_NAME} right now
          </h2>
          <p className="flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-xs font-semibold text-slate-200">
            <span className="relative flex h-2 w-2" aria-hidden="true">
              {summary.status === 'ready' && <span className="absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-60 motion-safe:animate-ping" />}
              <span className={`relative inline-flex h-2 w-2 rounded-full ${summary.status === 'unavailable' ? 'bg-slate-400' : 'bg-green-400'}`} />
            </span>
            {summary.status === 'unavailable' ? 'Offline' : 'Live'}
          </p>
        </div>

        <dl className="mt-5 grid grid-cols-2 gap-3">
          {tiles.map((tile, index) => (
            <div key={tile.label} className={`flex flex-col-reverse justify-end rounded-xl border border-white/10 bg-white/5 p-4 ${index === 0 ? 'col-span-2' : ''}`}>
              <dt className="mt-1 text-sm text-slate-300">{tile.label}</dt>
              <dd className={`font-display font-extrabold tabular-nums tracking-tight text-white ${index === 0 ? 'text-5xl' : 'text-3xl'}`}>
                {tile.value !== null ? (
                  tile.value.toLocaleString('en-GB')
                ) : summary.status === 'loading' ? (
                  <>
                    <span className={`inline-block rounded-md bg-white/10 align-middle motion-safe:animate-pulse ${index === 0 ? 'h-11 w-28' : 'h-8 w-16'}`} aria-hidden="true" />
                    <span className="sr-only">Loading</span>
                  </>
                ) : (
                  <>
                    <span aria-hidden="true">–</span>
                    <span className="sr-only">Not available</span>
                  </>
                )}
              </dd>
            </div>
          ))}
        </dl>

        {/* The path blood takes, and so the order of the three groups the platform serves. */}
        <ol className="mt-5 flex items-center justify-between gap-1 rounded-xl border border-white/10 bg-white/5 px-3 py-3" aria-label="The path of a donation">
          {STAGES.map(({ icon: Icon, label }, index) => (
            <li key={label} className="flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-white sm:gap-2 sm:text-sm">
              {index > 0 && <ArrowRight className="h-4 w-4 shrink-0 text-brand-300 sm:mr-1" aria-hidden="true" />}
              {/* On a phone there is room for the three names and the arrows, not for the pictures as well. */}
              <Icon className="hidden h-4 w-4 shrink-0 text-brand-300 sm:block" aria-hidden="true" />
              {label}
            </li>
          ))}
        </ol>

        <p className="mt-4 text-sm text-slate-300">
          {summary.status === 'unavailable'
            ? 'The live figures cannot be loaded at the moment. The rest of the page works as usual.'
            : 'Counted from the database and refreshed every minute.'}
        </p>
      </div>
    </section>
  );
}
