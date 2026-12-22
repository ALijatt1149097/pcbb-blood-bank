// The public board of blood appeals. Anyone can read it, without an
// account. It shows what is needed and where, and never who: no patient, no
// family, no phone number. Those are shared only with a donor who offers.
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, HandHeart, Megaphone, PhoneCall, ShieldCheck, type LucideIcon } from 'lucide-react';
import { BLOOD_GROUPS, URGENCY_LABELS, type Urgency } from '../api';
import { useAuth } from '../auth';
import { AppealLine } from '../components/appeals';
import { Container } from '../components/home/parts';
import { PublicShell } from '../components/home/PublicShell';
import { Pager } from '../components/supply';
import { Alert, ButtonLink } from '../components/ui';
import { aGroup, type AppealBoard } from '../lib/appeals';
import { useDocumentTitle, useLoad } from '../lib/hooks';

const URGENCIES: Urgency[] = ['EMERGENCY', 'URGENT', 'ROUTINE'];
const selectClass = 'mt-1 block min-h-11 w-full rounded-lg border border-slate-500 bg-white px-3 text-base';

const STEPS: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: Megaphone, title: 'An appeal is posted', text: 'By a hospital, or by a person whose identity was checked.' },
  { icon: HandHeart, title: 'A donor offers', text: 'Anyone whose blood suits the patient can say "I can donate".' },
  { icon: PhoneCall, title: 'The two are put in touch', text: 'Only then does each see the other\'s phone number.' },
];

export function Appeals() {
  useDocumentTitle('Blood appeals');
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const give = (BLOOD_GROUPS as readonly string[]).includes(params.get('give') ?? '') ? params.get('give')! : '';
  const city = params.get('city') ?? '';
  const urgency = (URGENCIES as string[]).includes(params.get('urgency') ?? '') ? (params.get('urgency') as Urgency) : '';
  const page = Math.max(1, Number(params.get('page')) || 1);

  const query = new URLSearchParams();
  if (give) query.set('donorGroup', give);
  if (city) query.set('city', city);
  if (urgency) query.set('urgency', urgency);
  if (page > 1) query.set('page', String(page));
  const board = useLoad<AppealBoard>(`/appeals${query.size ? `?${query}` : ''}`);
  const filtered = Boolean(give || city || urgency);

  /** Changes one filter and goes back to the first page. */
  function set(name: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    next.delete('page');
    setParams(next, { replace: true });
  }

  return (
    <PublicShell page="appeals">
      <section aria-labelledby="appeals-title" className="hero-backdrop relative isolate overflow-hidden border-b border-slate-200">
        <div className="hero-dots pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />
        <Container className="flex flex-wrap items-end justify-between gap-x-12 gap-y-8 py-12 sm:py-16">
          <div className="max-w-2xl">
            <p className="text-sm font-semibold uppercase tracking-widest text-brand-700">Blood appeals</p>
            <h1 id="appeals-title" className="mt-2 text-balance font-display text-4xl font-extrabold leading-tight tracking-tight text-slate-950 sm:text-5xl">
              People who need blood now
            </h1>
            <p className="mt-4 text-lg leading-relaxed text-slate-700">
              Appeals for donors from hospitals and from patients' families. If your blood suits, offer to give.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <ButtonLink to="/appeals/new" size="lg">
                Post an appeal
                <ArrowRight className="h-5 w-5" aria-hidden="true" />
              </ButtonLink>
              {user ? (
                <ButtonLink to="/appeals/mine" size="lg" variant="secondary">
                  My appeals and offers
                </ButtonLink>
              ) : (
                <ButtonLink to="/register" size="lg" variant="secondary">
                  Become a donor
                </ButtonLink>
              )}
            </div>
          </div>
          {board.data && (
            <p className="flex items-baseline gap-3" role="status">
              <span className="font-display text-6xl font-extrabold tracking-tight text-brand-700 tabular-nums">{board.data.open}</span>
              <span className="text-lg font-medium text-slate-700">open {board.data.open === 1 ? 'appeal' : 'appeals'}</span>
            </p>
          )}
        </Container>
      </section>

      <section aria-label="Open appeals" className="py-10 sm:py-14">
        <Container>
          <form className="grid grid-cols-1 gap-4 sm:grid-cols-3" role="search" aria-label="Filter the appeals" onSubmit={(e) => e.preventDefault()}>
            <div>
              <label htmlFor="give" className="block text-sm font-medium text-slate-800">
                Your blood group
              </label>
              <select id="give" className={selectClass} value={give} onChange={(e) => set('give', e.target.value)} aria-describedby="give-hint">
                <option value="">Any: show every appeal</option>
                {BLOOD_GROUPS.map((group) => (
                  <option key={group} value={group}>
                    {group}
                  </option>
                ))}
              </select>
              <p id="give-hint" className="mt-1 text-sm text-slate-600">
                Shows the patients your blood can go to.
              </p>
            </div>
            <div>
              <label htmlFor="city" className="block text-sm font-medium text-slate-800">
                City
              </label>
              <select id="city" className={selectClass} value={city} onChange={(e) => set('city', e.target.value)}>
                <option value="">All cities</option>
                {/* A city from a shared link stays selectable even when it has no open appeal any more. */}
                {city && !board.data?.cities.some((c) => c.city === city) && <option value={city}>{city} (0)</option>}
                {board.data?.cities.map((c) => (
                  <option key={c.city} value={c.city}>
                    {c.city} ({c.open})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="urgency" className="block text-sm font-medium text-slate-800">
                How urgent
              </label>
              <select id="urgency" className={selectClass} value={urgency} onChange={(e) => set('urgency', e.target.value)}>
                <option value="">Any</option>
                {URGENCIES.map((u) => (
                  <option key={u} value={u}>
                    {URGENCY_LABELS[u]}
                  </option>
                ))}
              </select>
            </div>
          </form>

          <div className="mt-8">
            {board.error && <Alert>{board.error}</Alert>}
            {!board.data && !board.error && <p className="py-10 text-center text-slate-600">Loading the appeals…</p>}
            {board.data && (
              <>
                <p className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-700" role="status">
                  <span>
                    {board.data.total} {board.data.total === 1 ? 'appeal' : 'appeals'}
                    {give ? ` ${aGroup(give)} donor can help with` : ''}
                    {city ? ` in ${city}` : ''}. The most urgent is first.
                  </span>
                  {filtered && (
                    <button type="button" className="min-h-8 font-medium text-blue-800 underline" onClick={() => setParams({}, { replace: true })}>
                      Clear the filters
                    </button>
                  )}
                </p>
                {board.data.items.length > 0 ? (
                  <ul className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                    {board.data.items.map((appeal) => (
                      <AppealLine key={appeal.id} appeal={appeal} />
                    ))}
                  </ul>
                ) : (
                  <div className="rounded-2xl border border-dashed border-slate-300 px-6 py-12 text-center">
                    <p className="text-lg font-semibold text-slate-900">{filtered ? 'No open appeal matches' : 'No open appeals right now'}</p>
                    <p className="mt-1 text-slate-700">
                      {filtered ? 'Try another city, or clear the filters.' : 'That is good news. Regular donors keep it that way.'}
                    </p>
                  </div>
                )}
                <Pager
                  page={board.data.page}
                  total={board.data.total}
                  pageSize={board.data.pageSize}
                  onChange={(next) => {
                    const to = new URLSearchParams(params);
                    if (next > 1) to.set('page', String(next));
                    else to.delete('page');
                    setParams(to);
                  }}
                />
              </>
            )}
          </div>
        </Container>
      </section>

      <section aria-labelledby="appeals-how" className="border-t border-slate-200 bg-slate-50 py-14 sm:py-16">
        <Container>
          <h2 id="appeals-how" className="font-display text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
            How an appeal works
          </h2>
          <ol className="mt-8 grid gap-8 sm:grid-cols-3">
            {STEPS.map(({ icon: Icon, title, text }, index) => (
              <li key={title} className="flex gap-4">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-100 text-brand-700">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="font-semibold text-slate-950">
                    <span className="sr-only">Step {index + 1}: </span>
                    {title}
                  </p>
                  <p className="mt-1 text-slate-700">{text}</p>
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-10 flex items-start gap-3 border-t border-slate-200 pt-6 text-slate-800">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
            <span>
              <strong className="font-semibold">Blood is never for sale.</strong> If anyone asks for money, do not pay: open the appeal and
              report it. In an emergency, also phone the hospital. See the{' '}
              <Link to="/donate" className="font-medium text-blue-800 underline">
                donor guide
              </Link>{' '}
              for who can give.
            </span>
          </p>
        </Container>
      </section>
    </PublicShell>
  );
}
