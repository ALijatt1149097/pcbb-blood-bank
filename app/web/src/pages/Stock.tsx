// Blood stock for the blood bank, the lab and auditors: how much of each
// group is usable, what needs doing today, and every bag one by one.
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BLOOD_GROUPS, type Page, type StockSummary, type UnitSummary } from '../api';
import { canRemoveBags, canSeeRequests, canTestBags, useAuth } from '../auth';
import { FilterLinks, Pager, StockGrid, UnitChip } from '../components/supply';
import { Alert, BloodBadge, Button, PageTitle } from '../components/ui';
import { bags, daysLeftText, formatDate } from '../lib/format';
import { useLoad } from '../lib/hooks';

const VIEWS = ['available', 'expiring', 'awaiting-tests', 'expired', 'reserved', 'issued', 'discarded', 'all'] as const;
type View = (typeof VIEWS)[number];
const VIEW_LABELS: Record<View, string> = {
  available: 'In stock',
  expiring: 'Use first',
  'awaiting-tests': 'Waiting for tests',
  expired: 'Expired',
  reserved: 'Reserved',
  issued: 'Sent to hospitals',
  discarded: 'Removed',
  all: 'All bags',
};
const EMPTY: Record<View, string> = {
  available: 'No usable bags match.',
  expiring: 'No bags are close to their expiry date.',
  'awaiting-tests': 'No bags are waiting for tests.',
  expired: 'No expired bags are on the shelf.',
  reserved: 'No bags are reserved for a request.',
  issued: 'No bags have been sent to a hospital yet.',
  discarded: 'No bags have been removed.',
  all: 'No bags match.',
};

export function Stock() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const view = (VIEWS as readonly string[]).includes(params.get('view') ?? '') ? (params.get('view') as View) : 'available';
  const bloodGroup = params.get('bloodGroup') ?? '';
  const search = params.get('search') ?? '';
  const page = Number(params.get('page') ?? 1);
  const [draft, setDraft] = useState(search);
  useEffect(() => setDraft(search), [search]);

  const summary = useLoad<StockSummary>('/stock/summary');
  const query = new URLSearchParams({ view, page: String(page) });
  if (bloodGroup) query.set('bloodGroup', bloodGroup);
  if (search) query.set('search', search);
  const list = useLoad<Page<UnitSummary>>(`/stock/units?${query}`);

  function update(changes: Record<string, string>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (!('page' in changes)) next.delete('page');
    setParams(next);
  }

  const totals = summary.data?.totals;
  const rules = summary.data?.rules;
  const counts: Partial<Record<View, number>> = totals
    ? { available: totals.available, expiring: totals.expiringSoon, 'awaiting-tests': totals.awaitingTests, expired: totals.expired, reserved: totals.reserved }
    : {};

  return (
    <>
      <PageTitle title="Blood stock" />

      {summary.error && <Alert>{summary.error}</Alert>}

      {/* What needs doing today, said to the people who can do it. */}
      {totals && user && (
        <div className="mb-6 space-y-3">
          {canTestBags(user.role) && totals.awaitingTests > 0 && (
            <Alert kind="info">
              <strong>{bags(totals.awaitingTests)}</strong> {totals.awaitingTests === 1 ? 'is' : 'are'} waiting for screening tests.{' '}
              <button type="button" className="font-semibold underline" onClick={() => update({ view: 'awaiting-tests', bloodGroup: '', search: '' })}>
                Show them
              </button>
            </Alert>
          )}
          {canRemoveBags(user.role) && totals.expired > 0 && (
            <Alert>
              <strong>{bags(totals.expired)}</strong> on the shelf {totals.expired === 1 ? 'is' : 'are'} past the expiry date and must be
              removed.{' '}
              <button type="button" className="font-semibold underline" onClick={() => update({ view: 'expired', bloodGroup: '', search: '' })}>
                Show them
              </button>
            </Alert>
          )}
        </div>
      )}

      {summary.data && (
        <section aria-labelledby="by-group" className="mb-8">
          <h2 id="by-group" className="mb-1 text-lg font-semibold">
            Usable bags by blood group <span className="font-normal text-slate-600">({totals?.available ?? 0} in total)</span>
          </h2>
          <p className="mb-3 text-sm text-slate-600">
            Tested, not reserved and in date. A group with fewer than {rules?.lowStockUnits} bags is marked as running low.
          </p>
          <StockGrid
            groups={summary.data.groups}
            linkFor={(group) => (
              <Link to={`/stock?view=available&bloodGroup=${encodeURIComponent(group)}`} className="absolute inset-0 rounded-xl">
                <span className="sr-only">Show the {group} bags in stock</span>
              </Link>
            )}
          />
        </section>
      )}

      <section aria-labelledby="bags-title">
        <h2 id="bags-title" className="mb-3 text-lg font-semibold">
          Bags
        </h2>
        <FilterLinks
          label="Which bags to show"
          options={VIEWS.map((value) => ({ value, label: VIEW_LABELS[value], count: counts[value], alert: value === 'expired' }))}
          current={view}
          onChange={(value) => update({ view: value })}
        />

        <form
          role="search"
          className="my-4 flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            update({ search: draft.trim() });
          }}
        >
          <div className="min-w-60 flex-1">
            <label htmlFor="bag-search" className="block text-sm font-medium">
              Find a bag by its number
            </label>
            <input
              id="bag-search"
              type="search"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="PCBB-2026-000042"
              className="mt-1 block min-h-11 w-full rounded-lg border border-slate-500 bg-white px-3"
            />
          </div>
          <div>
            <label htmlFor="bag-group" className="block text-sm font-medium">
              Blood group
            </label>
            <select
              id="bag-group"
              value={bloodGroup}
              onChange={(e) => update({ bloodGroup: e.target.value })}
              className="mt-1 block min-h-11 rounded-lg border border-slate-500 bg-white px-3"
            >
              <option value="">All groups</option>
              {BLOOD_GROUPS.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </div>
          <Button type="submit">Search</Button>
        </form>

        {list.error && <Alert>{list.error}</Alert>}

        {list.data && (
          <>
            <p className="mb-2 text-sm text-slate-700" role="status">
              {bags(list.data.total)} in “{VIEW_LABELS[view]}”
              {bloodGroup ? `, group ${bloodGroup}` : ''}
              {search ? `, number containing “${search}”` : ''}.
              {view === 'expiring' && rules ? ` These have ${rules.expiryWarningDays} days or fewer left.` : ''}
              {view === 'available' || view === 'expiring' ? ' The bag closest to its expiry date is listed first.' : ''}
            </p>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th scope="col" className="px-4 py-3">Bag number</th>
                    <th scope="col" className="px-4 py-3">Group</th>
                    <th scope="col" className="px-4 py-3">Use by</th>
                    <th scope="col" className="px-4 py-3">State</th>
                    <th scope="col" className="px-4 py-3">Given on</th>
                    <th scope="col" className="px-4 py-3">Request</th>
                  </tr>
                </thead>
                <tbody>
                  {list.data.items.map((unit) => (
                    <tr key={unit.id} className="border-t border-slate-200">
                      <td className="whitespace-nowrap px-4 py-3 font-medium tabular-nums">
                        <Link to={`/stock/${unit.id}`} className="text-blue-800 underline">
                          {unit.bagNumber}
                        </Link>
                      </td>
                      <td className="px-4 py-3"><BloodBadge group={unit.bloodGroup} /></td>
                      <td className="whitespace-nowrap px-4 py-3">
                        {formatDate(unit.expiresOn)}
                        {(unit.status === 'AVAILABLE' || unit.status === 'QUARANTINE' || unit.status === 'RESERVED') && (
                          <span className={`block text-xs ${unit.expired ? 'font-semibold text-red-800' : 'text-slate-600'}`}>{daysLeftText(unit.daysLeft)}</span>
                        )}
                      </td>
                      <td className="px-4 py-3"><UnitChip unit={unit} /></td>
                      <td className="whitespace-nowrap px-4 py-3">{formatDate(unit.collectedOn)}</td>
                      <td className="px-4 py-3">
                        {unit.request ? (
                          <>
                            {/* The lab works with bags, not with requests, so it gets the number without a link. */}
                            {user && canSeeRequests(user.role) ? (
                              <Link to={`/requests/${unit.request.id}`} className="whitespace-nowrap text-blue-800 underline">
                                {unit.request.number}
                              </Link>
                            ) : (
                              <span className="whitespace-nowrap tabular-nums">{unit.request.number}</span>
                            )}
                            {unit.request.hospital && <span className="block text-xs text-slate-600">{unit.request.hospital}</span>}
                          </>
                        ) : (
                          <span aria-hidden="true">–</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {list.data.items.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-600">
                        {EMPTY[view]}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <Pager page={page} total={list.data.total} pageSize={list.data.pageSize} onChange={(next) => update({ page: String(next) })} />
          </>
        )}
      </section>
    </>
  );
}
