// The first thing a visitor sees: what PCBB is in a few words, the ways in,
// a picture, and three live totals. Nothing about any one person is shown
// here: records are for people who have signed in.
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowRight, LayoutDashboard } from 'lucide-react';
import { useAuth } from '../../auth';
import { FULL_NAME } from '../../lib/brand';
import type { SummaryState } from '../../lib/hooks';
import { msg, rich, t } from '../../lib/i18n';
import { buttonClass, ButtonLink } from '../ui';
import { DropCluster } from './art';
import { Container, textLink } from './parts';

export function Hero({ summary }: { summary: SummaryState }) {
  const { user } = useAuth();
  return (
    <section aria-labelledby="hero-title" className="hero-backdrop relative isolate overflow-hidden">
      <Container className="grid items-center gap-x-10 gap-y-6 pt-14 sm:pt-20 md:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)] md:pt-14 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-x-12 lg:pt-16">
        <div>
          <p className="text-[0.8rem] font-semibold uppercase tracking-[0.16em] text-brand-700 sm:text-sm sm:tracking-[0.2em]">{t(FULL_NAME)}</p>
          <h1
            id="hero-title"
            className="mt-4 font-display text-[clamp(2.4rem,12.5vw,3.25rem)] font-extrabold leading-[0.98] tracking-tight text-slate-950 sm:text-7xl md:text-[3.5rem] lg:text-[4.5rem] xl:text-[5.25rem]"
          >
            {/* Two short lines, the second in the brand red. On a phone the size follows the screen's width, so each line stays whole. */}
            <span className="block">{t('Every drop')}</span> <span className="block text-brand-700">{t('accounted for.')}</span>
          </h1>
          <p className="mt-6 max-w-md text-xl leading-relaxed text-slate-700">
            {t('One platform that links donors, the blood bank and hospitals.')}
          </p>

          <div className="mt-8 flex flex-wrap gap-3">
            {user ? (
              <ButtonLink to="/dashboard" size="lg">
                <LayoutDashboard className="h-5 w-5" aria-hidden="true" />
                {t('Open your dashboard')}
              </ButtonLink>
            ) : (
              <ButtonLink to="/register" size="lg">
                {t('Become a donor')}
                <ArrowRight className="h-5 w-5" aria-hidden="true" />
              </ButtonLink>
            )}
            <a href="#how" className={buttonClass('secondary', 'lg')}>
              {t('See how it works')}
              <ArrowDown className="h-5 w-5" aria-hidden="true" />
            </a>
          </div>
          <p className="mt-5 text-slate-700">
            {user ? (
              rich('You are signed in as {name}.', { name: <strong>{user.fullName}</strong> })
            ) : (
              <>
                {t('Already registered?')}{' '}
                <Link to="/login" className={textLink}>
                  {t('Sign in')}
                </Link>
              </>
            )}
          </p>
        </div>

        <DropCluster className="mx-auto w-full max-w-[19rem] sm:max-w-sm md:max-w-none" />
      </Container>

      <LiveTotals summary={summary} />
    </section>
  );
}

const FIGURES = [
  { key: 'donors', label: msg('donors on the register') },
  { key: 'donations', label: msg('donations recorded') },
  { key: 'hospitals', label: msg('hospitals connected') },
] as const;

/**
 * Three totals, counted from the database by the server and refreshed every
 * minute. They are set in large type with no frame around them. If they
 * cannot be loaded the line under them says so, and the rest of the page
 * carries on.
 */
function LiveTotals({ summary }: { summary: SummaryState }) {
  const offline = summary.status === 'unavailable';
  return (
    <Container className="pb-14 pt-10 sm:pb-16 md:pt-8 lg:pt-6">
      <dl className="grid grid-cols-3 divide-x divide-slate-200 border-y border-slate-200">
        {FIGURES.map((figure) => {
          const value = summary.status === 'ready' ? summary.data[figure.key] : null;
          return (
            // The label comes first in the code, as a list of terms needs, and is shown under its number.
            <div key={figure.key} className="flex flex-col-reverse justify-end px-3 py-6 first:ps-0 sm:px-8 sm:py-8">
              <dt className="mt-2 text-sm leading-snug text-slate-700 sm:text-base">{t(figure.label)}</dt>
              <dd className="font-display text-4xl font-extrabold tabular-nums leading-none tracking-tight text-slate-950 sm:text-6xl">
                {value !== null ? (
                  value.toLocaleString('en-GB')
                ) : summary.status === 'loading' ? (
                  <>
                    <span className="inline-block h-9 w-16 rounded-md bg-slate-200 align-top motion-safe:animate-pulse sm:h-14 sm:w-28" aria-hidden="true" />
                    <span className="sr-only">{t('Loading')}</span>
                  </>
                ) : (
                  <>
                    <span aria-hidden="true">–</span>
                    <span className="sr-only">{t('Not available')}</span>
                  </>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
      <p className="mt-3 flex items-center gap-2 text-sm text-slate-600">
        <span className="relative flex h-2 w-2" aria-hidden="true">
          {summary.status === 'ready' && <span className="absolute inline-flex h-full w-full rounded-full bg-green-500 opacity-60 motion-safe:animate-ping" />}
          <span className={`relative inline-flex h-2 w-2 rounded-full ${offline ? 'bg-slate-400' : 'bg-green-600'}`} />
        </span>
        {offline ? t('The live figures cannot be loaded right now.') : t('Live figures, counted from the database every minute.')}
      </p>
    </Container>
  );
}
