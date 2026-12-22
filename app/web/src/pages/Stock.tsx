// Blood stock for the blood bank, the lab and auditors: how much of each
// group is usable, what needs doing today, and every bag one by one.
import { msg, rich, t } from '../lib/i18n';
import { ltr } from '../lib/compatibility';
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
  available: msg('In stock'),
  expiring: msg('Use first'),
  'awaiting-tests': msg('Waiting for tests'),
  expired: msg('Expired'),
  reserved: msg('Reserved'),
  issued: msg('Sent to hospitals'),
  discarded: msg('Removed'),
  all: msg('All bags'),
};
const EMPTY: Record<View, string> = {
  available: msg('No usable bags match.'),
  expiring: msg('No bags are close to their expiry date.'),
  'awaiting-tests': msg('No bags are waiting for tests.'),
  expired: msg('No expired bags are on the shelf.'),
  reserved: msg('No bags are reserved for a request.'),
  issued: msg('No bags have been sent to a hospital yet.'),
  discarded: msg('No bags have been removed.'),
  all: msg('No bags match.'),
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
      <PageTitle title={t('Blood stock')} />

      {summary.error && <Alert>{summary.error}</Alert>}

      {/* What needs doing today, said to the people who can do it. */}
      {totals && user && (
        <div className="mb-6 space-y-3">
          {canTestBags(user.role) && totals.awaitingTests > 0 && (
            <Alert kind="info">
              {rich(totals.awaitingTests === 1 ? '{bags} is waiting for screening tests.' : '{bags} are waiting for screening tests.', { bags: <strong>{bags(totals.awaitingTests)}</strong> })}{' '}
              <button type="button" className="font-semibold underline" onClick={() => update({ view: 'awaiting-tests', bloodGroup: '', search: '' })}>
                {t('Show them')}
              </button>
            </Alert>
          )}
          {canRemoveBags(user.role) && totals.expired > 0 && (
            <Alert>
              {rich(totals.expired === 1 ? '{bags} on the shelf is past the expiry date and must be removed.' : '{bags} on the shelf are past the expiry date and must be removed.', { bags: <strong>{bags(totals.expired)}</strong> })}{' '}
              <button type="button" className="font-semibold underline" onClick={() => update({ view: 'expired', bloodGroup: '', search: '' })}>
                {t('Show them')}
              </button>
            </Alert>
          )}
        </div>
      )}

      {summary.data && (
        <section aria-labelledby="by-group" className="mb-8">
          <h2 id="by-group" className="mb-1 text-lg font-semibold">
            {t('Usable bags by blood group')} <span className="font-normal text-slate-600">({t('{n} in total', { n: totals?.available ?? 0 })})</span>
          </h2>
          <p className="mb-3 text-sm text-slate-600">
            {t('Tested, not reserved and in date. A group with fewer than {n} bags is marked as running low.', { n: rules?.lowStockUnits ?? '' })}
          </p>
          <StockGrid
            groups={summary.data.groups}
            linkFor={(group) => (
              <Link to={`/stock?view=available&bloodGroup=${encodeURIComponent(group)}`} className="absolute inset-0 rounded-lg">
                <span className="sr-only">{t('Show the {group} bags in stock', { group })}</span>
              </Link>
            )}
          />
        </section>
      )}

      <section aria-labelledby="bags-title">
        <h2 id="bags-title" className="mb-3 text-lg font-semibold">
          {t('Bags')}
        </h2>
        <FilterLinks
          label={t('Which bags to show')}
          options={VIEWS.map((value) => ({ value, label: t(VIEW_LABELS[value]), count: counts[value], alert: value === 'expired' }))}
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
              {t('Find a bag by its number')}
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
              {t('Blood group')}
            </label>
            <select
              id="bag-group"
              value={bloodGroup}
              onChange={(e) => update({ bloodGroup: e.target.value })}
              className="mt-1 block min-h-11 rounded-lg border border-slate-500 bg-white px-3"
            >
              <option value="">{t('All groups')}</option>
              {BLOOD_GROUPS.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </div>
          <Button type="submit">{t('Search')}</Button>
        </form>

        {list.error && <Alert>{list.error}</Alert>}

        {list.data && (
          <>
            <p className="mb-2 text-sm text-slate-700" role="status">
              {t('{bags} in “{view}”', { bags: bags(list.data.total), view: t(VIEW_LABELS[view]) })}
              {bloodGroup ? t(', group {group}', { group: ltr(bloodGroup) }) : ''}
              {search ? t(', number containing “{text}”', { text: ltr(search) }) : ''}
              {t('.')}
              {view === 'expiring' && rules ? ` ${t('These have {n} days or fewer left.', { n: rules.expiryWarningDays })}` : ''}
              {view === 'available' || view === 'expiring' ? ` ${t('The bag closest to its expiry date is listed first.')}` : ''}
            </p>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-start text-sm">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th scope="col" className="px-4 py-3">{t('Bag number')}</th>
                    <th scope="col" className="px-4 py-3">{t('Group')}</th>
                    <th scope="col" className="px-4 py-3">{t('Use by')}</th>
                    <th scope="col" className="px-4 py-3">{t('State')}</th>
                    <th scope="col" className="px-4 py-3">{t('Given on')}</th>
                    <th scope="col" className="px-4 py-3">{t('Request')}</th>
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
                            {unit.request.hospital && <bdi className="block text-xs text-slate-600">{unit.request.hospital}</bdi>}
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
                        {t(EMPTY[view])}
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
