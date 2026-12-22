// A few totals, counted from the database by the server and refreshed every
// minute. They overlap the bottom of the hero so the page opens with proof
// that the system is running, not only a description of it.
import type { SummaryState } from '../../lib/hooks';
import { Container } from './parts';

const FIGURES = [
  { key: 'donors', label: 'donors on the register' },
  { key: 'donations', label: 'donations recorded' },
  { key: 'hospitals', label: 'hospitals connected' },
] as const;

export function LiveFigures({ summary }: { summary: SummaryState }) {
  return (
    <section aria-labelledby="figures-title" className="relative z-10 -mt-14">
      <Container>
        <div className="grid gap-px overflow-hidden rounded-2xl border border-slate-200 bg-slate-200 shadow-lg shadow-slate-900/5 lg:grid-cols-[1.25fr_3fr]">
          <div className="bg-white p-6">
            <h2 id="figures-title" className="flex items-center gap-2 font-display text-lg font-bold text-slate-950">
              <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
                {summary.status === 'ready' && (
                  <span className="absolute inline-flex h-full w-full rounded-full bg-green-500 opacity-60 motion-safe:animate-ping" />
                )}
                <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${summary.status === 'unavailable' ? 'bg-slate-400' : 'bg-green-600'}`} />
              </span>
              PCBB right now
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {summary.status === 'unavailable'
                ? 'The live figures cannot be loaded at the moment. The rest of the page works as usual.'
                : 'Counted from the demo database and refreshed every minute.'}
            </p>
          </div>
          <dl className="grid grid-cols-3 gap-px">
            {FIGURES.map((figure) => (
              <div key={figure.key} className="flex flex-col-reverse justify-end bg-white p-4 sm:p-6">
                <dt className="mt-1 text-sm font-medium text-slate-600">{figure.label}</dt>
                <dd className="font-display text-3xl font-extrabold tabular-nums tracking-tight text-slate-950 sm:text-4xl">
                  {summary.status === 'ready' ? (
                    summary.data[figure.key].toLocaleString('en-GB')
                  ) : summary.status === 'loading' ? (
                    <>
                      <span className="inline-block h-8 w-14 rounded-md bg-slate-100 align-middle motion-safe:animate-pulse sm:h-9 sm:w-20" aria-hidden="true" />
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
        </div>
      </Container>
    </section>
  );
}
