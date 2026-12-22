// The shortage forecast: for each blood group, how the stock is expected to
// move over the next two weeks, and a warning before it runs low.
//
// The numbers are worked out by the server (app/api/src/lib/forecast.ts)
// from three things anyone can check: how much was used in the last four
// weeks, the requests hospitals have waiting, and the people signed up for
// blood drives. This screen draws them: one small chart per group, worst
// first, and a table with the same numbers.
import { Link } from 'react-router-dom';
import { CircleAlert, CircleCheck, Eye, TrendingDown, TriangleAlert, type LucideIcon } from 'lucide-react';
import { canReadDonors, useAuth } from '../auth';
import { ForecastChart } from '../components/ForecastChart';
import { Chip } from '../components/supply';
import { Alert, PageTitle } from '../components/ui';
import { useLoad } from '../lib/hooks';
import { forecastText, formatDay, type Forecast as ForecastData, type ForecastGroup, type ForecastStatus } from '../lib/outreach';

const LOOK: Record<ForecastStatus, { label: string; tone: 'red' | 'amber' | 'blue' | 'green'; icon: LucideIcon }> = {
  OUT: { label: 'None in stock', tone: 'red', icon: CircleAlert },
  LOW: { label: 'Low now', tone: 'amber', icon: TriangleAlert },
  WARNING: { label: 'Low within a week', tone: 'amber', icon: TrendingDown },
  WATCH: { label: 'Watch', tone: 'blue', icon: Eye },
  OK: { label: 'Steady', tone: 'green', icon: CircleCheck },
};
const ORDER: ForecastStatus[] = ['OUT', 'LOW', 'WARNING', 'WATCH', 'OK'];

export function StatusChip({ status }: { status: ForecastStatus }) {
  return (
    <Chip tone={LOOK[status].tone} icon={LOOK[status].icon}>
      {LOOK[status].label}
    </Chip>
  );
}

/** The few words that open the screen: what needs attention first. */
function headline(groups: ForecastGroup[]): string {
  const names = (status: ForecastStatus) => groups.filter((group) => group.status === status).map((group) => group.bloodGroup);
  const list = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);
  const parts = [
    names('OUT').length > 0 ? `${list(names('OUT'))} ${names('OUT').length === 1 ? 'is' : 'are'} out of stock` : '',
    names('LOW').length > 0 ? `${list(names('LOW'))} ${names('LOW').length === 1 ? 'is' : 'are'} low now` : '',
    names('WARNING').length > 0 ? `${list(names('WARNING'))} ${names('WARNING').length === 1 ? 'is' : 'are'} expected to run low within a week` : '',
  ].filter(Boolean);
  if (parts.length === 0) return 'No blood group is expected to run low in the next two weeks.';
  const text = parts.join('. ');
  return `${text}.`;
}

export function Forecast() {
  const { user } = useAuth();
  const { data, error } = useLoad<ForecastData>('/forecast');
  const showDonors = user ? canReadDonors(user.role) : false;

  if (error) return <Alert>{error}</Alert>;
  if (!data) return <p className="text-slate-600">Working out the forecast…</p>;

  const { rules } = data;
  const worstFirst = [...data.groups].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || (a.lowIn ?? 99) - (b.lowIn ?? 99));

  return (
    <>
      <PageTitle title="Shortage forecast" />
      <p className="-mt-3 max-w-3xl text-slate-700">
        The expected stock of each blood group for the next {rules.horizonDays} days, so there is time to call donors before a
        group runs low. A group is low under {rules.lowStockUnits} bags.
      </p>
      <p className="mt-4 max-w-3xl border-l-4 border-brand-600 py-1 pl-4 text-lg font-medium text-slate-950" role="status">
        {headline(data.groups)}
      </p>

      <section aria-labelledby="charts-title" className="mt-8">
        <h2 id="charts-title" className="text-lg font-semibold">
          Day by day, worst first
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          The blue line is the expected number of usable bags. The dashed line is the low mark. Each chart has its own scale. Point
          at a chart, or use the arrow keys on it, to read single days.
        </p>
        <ul className="mt-4 grid grid-cols-1 gap-x-8 sm:grid-cols-2 lg:grid-cols-4">
          {worstFirst.map((group) => (
            <li key={group.bloodGroup} className="border-t border-slate-200 py-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-2xl font-extrabold tracking-tight text-slate-950">{group.bloodGroup}</h3>
                <StatusChip status={group.status} />
              </div>
              <p className="mt-1 min-h-10 text-sm leading-5 text-slate-800">{forecastText(group)}.</p>
              <ForecastChart group={group} low={rules.lowStockUnits} />
              <p className="mt-2 text-sm text-slate-700">
                <span className="tabular-nums">{group.available}</span> now, about <span className="tabular-nums">{group.endStock}</span> in {rules.horizonDays} days.
                {showDonors && group.status !== 'OK' && group.donorsReady > 0 && (
                  <>
                    {' '}
                    <Link to={`/donors?bloodGroup=${encodeURIComponent(group.bloodGroup)}`} className="font-medium text-blue-800 underline">
                      {group.donorsReady} {group.donorsReady === 1 ? 'donor' : 'donors'} may give now
                    </Link>
                  </>
                )}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="table-title" className="mt-6">
        <h2 id="table-title" className="text-lg font-semibold">
          The numbers behind the charts
        </h2>
        <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-100 text-slate-700">
              <tr>
                <th scope="col" className="px-4 py-3">Group</th>
                <th scope="col" className="px-4 py-3 text-right">In stock</th>
                <th scope="col" className="px-4 py-3 text-right">With the lab</th>
                <th scope="col" className="px-4 py-3 text-right">Used a day</th>
                <th scope="col" className="px-4 py-3 text-right">Comes in a day</th>
                <th scope="col" className="px-4 py-3 text-right">Asked for, waiting</th>
                <th scope="col" className="px-4 py-3 text-right">From drives</th>
                <th scope="col" className="px-4 py-3 text-right">Will expire</th>
                <th scope="col" className="px-4 py-3 text-right">In {rules.horizonDays} days</th>
                <th scope="col" className="px-4 py-3">Forecast</th>
              </tr>
            </thead>
            <tbody>
              {data.groups.map((group) => (
                <tr key={group.bloodGroup} className="border-t border-slate-200">
                  <th scope="row" className="px-4 py-3 text-base font-bold text-brand-700">{group.bloodGroup}</th>
                  <td className="px-4 py-3 text-right tabular-nums">{group.available}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{group.awaitingTests}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{group.dailyUse.toFixed(2)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{group.dailyIncoming.toFixed(2)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{group.pendingBags}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{group.fromDrives}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{group.expiring}</td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">{group.endStock}</td>
                  <td className="px-4 py-3">
                    <StatusChip status={group.status} />
                    {group.lowOn && group.lowIn !== 0 && <span className="mt-0.5 block text-xs text-slate-600">low from {formatDay(group.lowOn)}</span>}
                    {group.shortfall > 0 && <span className="mt-0.5 block text-xs text-slate-600">short by about {group.shortfall} bags</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-2">
        <section aria-labelledby="drives-title">
          <h2 id="drives-title" className="text-lg font-semibold">
            Blood drives counted in
          </h2>
          {data.drives.length === 0 ? (
            <p className="mt-2 text-slate-700">No approved drive falls inside the forecast.</p>
          ) : (
            <ul className="mt-2 divide-y divide-slate-200 border-y border-slate-200">
              {data.drives.map((drive) => (
                <li key={drive.id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2.5">
                  <span>
                    <Link to={`/drives/${drive.id}`} className="font-medium text-blue-800 underline">
                      {drive.organisation}
                    </Link>
                    <span className="text-slate-700">, {drive.city}, {formatDay(drive.day)}</span>
                  </span>
                  <span className="text-sm text-slate-700">
                    {drive.signedUp} signed up, about {drive.expectedBags} bags
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="method-title">
          <h2 id="method-title" className="text-lg font-semibold">
            How it is worked out
          </h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-slate-800">
            <li>Start with the usable bags on the shelf, each with its expiry date.</li>
            <li>Every day, take away what hospitals used on an average day in the last {rules.lookbackDays} days, oldest bags first, and what expires.</li>
            <li>Take away the requests that are waiting, on the day they are needed.</li>
            <li>
              Add the bags with the lab, an average day's donations, and {Math.round(rules.driveShowRate * 100)} in 100 of the people
              signed up for a drive. {Math.round(rules.passRate * 100)} in 100 bags are expected to pass the tests.
            </li>
          </ul>
          <p className="mt-3 text-sm text-slate-600">It is an estimate. One large accident can use a week of a group in an hour.</p>
        </section>
      </div>
    </>
  );
}
