// The university leaderboard: a public page that ranks universities by the
// blood their donors gave. Groups, never people: no donor is named, and a
// university appears only once it has a few members (the server decides).
import { msg, rich, t } from '../lib/i18n';
import { useSearchParams, Link } from 'react-router-dom';
import { ArrowRight, GraduationCap } from 'lucide-react';
import { useAuth } from '../auth';
import { Container } from '../components/home/parts';
import { PublicShell } from '../components/home/PublicShell';
import { Alert, ButtonLink } from '../components/ui';
import { type CommunityInfo, type LeaderboardInfo, type Period, type Standing } from '../lib/community';
import { formatDate } from '../lib/format';
import { useDocumentTitle, useLoad } from '../lib/hooks';

const PERIOD_LABELS: Record<Period, string> = { year: msg('This year'), all: msg('All time') };

/** The two views, as links: the choice is part of the address, so it can be shared and survives a reload. */
function PeriodSwitch({ period }: { period: Period }) {
  return (
    <nav aria-label={t('Period')} className="inline-flex rounded-lg border border-slate-300 bg-white p-1">
      {(Object.keys(PERIOD_LABELS) as Period[]).map((value) => (
        <Link
          key={value}
          to={value === 'year' ? '/leaderboard' : `/leaderboard?period=${value}`}
          aria-current={value === period ? 'true' : undefined}
          className={`inline-flex min-h-11 items-center rounded-md px-4 text-sm font-semibold ${
            value === period ? 'bg-brand-600 text-white' : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          {t(PERIOD_LABELS[value])}
        </Link>
      ))}
    </nav>
  );
}

function Board({ standings, mine }: { standings: Standing[]; mine: string | null }) {
  // The longest bar belongs to the top university; the others are drawn against it.
  const most = Math.max(...standings.map((row) => row.donations), 1);
  return (
    <table className="w-full border-collapse text-start">
      <caption className="sr-only">{t('Universities in order of the blood their donors gave, most first')}</caption>
      <thead>
        <tr className="border-b border-slate-300 text-sm text-slate-600">
          <th scope="col" className="w-14 py-2 pe-2 font-semibold sm:w-20">
            {t('Place')}
          </th>
          <th scope="col" className="py-2 pe-4 font-semibold">
            {t('University')}
          </th>
          <th scope="col" className="py-2 pe-4 text-end font-semibold">
            {t('Donations')}
          </th>
          <th scope="col" className="hidden py-2 pe-4 text-end font-semibold sm:table-cell">
            {t('Donors who gave')}
          </th>
          <th scope="col" className="hidden py-2 text-end font-semibold md:table-cell">
            {t('Members')}
          </th>
        </tr>
      </thead>
      <tbody>
        {standings.map((row) => {
          const own = row.campusId === mine;
          return (
            <tr key={row.campusId} className={`border-b border-slate-200 align-top ${own ? 'bg-brand-50' : ''}`}>
              <td className={`py-4 pe-2 font-display text-2xl font-extrabold tabular-nums ${row.rank <= 3 ? 'text-brand-700' : 'text-slate-500'} ${own ? 'ps-3' : ''}`}>
                {row.rank}
              </td>
              <th scope="row" className="py-4 pe-4 font-normal">
                <span className="block font-semibold text-slate-950">
                  <bdi>{row.name}</bdi>
                  {own && <span className="ms-2 rounded-full bg-brand-600 px-2 py-0.5 align-middle text-xs font-bold text-white">{t('Your university')}</span>}
                </span>
                <span className="block text-sm text-slate-600"><bdi>{row.city}</bdi></span>
                {/* A picture of the same number that stands in the next column. */}
                <span className="mt-2 block h-1.5 max-w-md rounded-full bg-slate-100" aria-hidden="true">
                  <span className="block h-full rounded-full bg-brand-600" style={{ width: `${Math.max((row.donations / most) * 100, row.donations ? 3 : 0)}%` }} />
                </span>
              </th>
              <td className="py-4 pe-4 text-end text-xl font-bold tabular-nums text-slate-950">{row.donations}</td>
              <td className="hidden py-4 pe-4 text-end tabular-nums text-slate-700 sm:table-cell">{row.donors}</td>
              <td className={`hidden py-4 text-end tabular-nums text-slate-700 md:table-cell ${own ? 'pe-3' : ''}`}>{row.members}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function Leaderboard() {
  useDocumentTitle(t('University leaderboard'));
  const { user } = useAuth();
  const [params] = useSearchParams();
  const period: Period = params.get('period') === 'all' ? 'all' : 'year';
  const board = useLoad<LeaderboardInfo>(`/leaderboard?period=${period}`);
  // A signed-in donor's own university is marked on the board.
  const isDonor = user?.role === 'DONOR';
  const own = useLoad<CommunityInfo>(isDonor ? '/community' : null);
  const mine = own.data?.campus.current ?? null;
  const data = board.data?.period === period ? board.data : null;

  return (
    <PublicShell page="leaderboard">
      <section aria-labelledby="board-title" className="hero-backdrop relative isolate overflow-hidden border-b border-slate-200">
        <div className="hero-dots pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />
        <Container className="py-12 sm:py-16">
          <p className="flex items-center gap-2 text-sm font-semibold uppercase tracking-widest text-brand-700">
            <GraduationCap className="h-4 w-4" aria-hidden="true" />
            {t('University leaderboard')}
          </p>
          <h1 id="board-title" className="mt-2 max-w-3xl text-balance font-display text-4xl font-extrabold leading-tight tracking-tight text-slate-950 sm:text-5xl">
            {t('Which university gives the most blood?')}
          </h1>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-slate-700">
            {t('Every donation a member makes counts for their university. Universities are ranked, never people: no donor is named here.')}
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3">
            {!user && (
              <ButtonLink to="/register" size="lg">
                {t('Give blood for your university')}
                <ArrowRight className="h-5 w-5" aria-hidden="true" />
              </ButtonLink>
            )}
            {isDonor && !mine && own.data && (
              <ButtonLink to="/community#university" size="lg">
                {t('Choose your university')}
                <ArrowRight className="h-5 w-5" aria-hidden="true" />
              </ButtonLink>
            )}
            {isDonor && mine && (
              <p className="text-slate-800">
                {rich('You give blood for {name}.', { name: <strong className="font-semibold"><bdi>{mine.name}</bdi></strong> })}{' '}
                <Link to="/community#invite" className="font-medium text-blue-800 underline">
                  {t('Invite classmates')}
                </Link>
              </p>
            )}
          </div>
        </Container>
      </section>

      <section aria-labelledby="standings-title" className="py-12 sm:py-16">
        <Container>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 id="standings-title" className="font-display text-2xl font-bold tracking-tight text-slate-950">
                {period === 'year' ? t('Standings this year') : t('Standings, all time')}
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                {data?.from ? `${t('Donations since {date}.', { date: formatDate(data.from) })} ` : ''}
                {t('Demo figures: the universities are real, the numbers are made up.')}
              </p>
            </div>
            <PeriodSwitch period={period} />
          </div>

          <div className="mt-6">
            {board.error && <Alert>{board.error}</Alert>}
            {!data && !board.error && <p className="text-slate-600">{t('Loading the standings…')}</p>}
            {data && data.standings.length > 0 && <Board standings={data.standings} mine={mine?.id ?? null} />}
            {data && data.standings.length === 0 && (
              <p className="max-w-xl text-lg text-slate-800">
                {t('No university has {n} members yet. Be the first to bring yours onto the board.', { n: data.minMembers })}
              </p>
            )}
          </div>

          {data && (
            <p className="mt-6 max-w-2xl text-sm text-slate-600">
              {t('A university appears once {n} of its donors have joined it, so that no line is one person\'s record.', { n: data.minMembers })}
              {data.gettingStarted > 0 &&
                ` ${
                  data.gettingStarted === 1
                    ? t('1 more university is getting started and will appear when it reaches {n}.', { n: data.minMembers })
                    : t('{count} more universities are getting started and will appear when they reach {n}.', { count: data.gettingStarted, n: data.minMembers })
                }`}{' '}
              {t('Donors choose their own university. PCBB does not check that they study there.')}
            </p>
          )}
        </Container>
      </section>
    </PublicShell>
  );
}
