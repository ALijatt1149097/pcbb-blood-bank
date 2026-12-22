// The list of hospital blood requests. A hospital sees its own. The blood
// bank sees every hospital's, with the most urgent at the top.
import { rich, t } from '../lib/i18n';
import { Link, useSearchParams } from 'react-router-dom';
import { REQUEST_REASONS, type Page, type RequestCounts, type RequestSummary } from '../api';
import { canRequestBlood, useAuth } from '../auth';
import { FilterLinks, Pager, RequestChip, UrgencyChip } from '../components/supply';
import { Alert, BloodBadge, ButtonLink, PageTitle } from '../components/ui';
import { formatDate, formatDateTime } from '../lib/format';
import { useLoad } from '../lib/hooks';

const VIEWS = ['open', 'waiting', 'closed', 'all'] as const;
type View = (typeof VIEWS)[number];

export function Requests() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const view = (VIEWS as readonly string[]).includes(params.get('view') ?? '') ? (params.get('view') as View) : 'open';
  const page = Number(params.get('page') ?? 1);
  const list = useLoad<Page<RequestSummary>>(`/requests?view=${view}&page=${page}`);
  const counts = useLoad<RequestCounts>('/requests/summary');

  if (!user) return null;
  const isHospital = canRequestBlood(user.role);
  const open = counts.data ? counts.data.pending + counts.data.approved + counts.data.dispatched : undefined;
  const options: { value: View; label: string; count?: number }[] = [
    { value: 'open', label: t('Open'), count: open },
    // "Waiting" is the blood bank's to-do list. A hospital has it inside "Open".
    ...(isHospital ? [] : [{ value: 'waiting' as View, label: t('Waiting for a decision'), count: counts.data?.pending }]),
    { value: 'closed', label: t('Finished') },
    { value: 'all', label: t('All') },
  ];
  const empty: Record<View, string> = {
    open: isHospital ? t('Your hospital has no open requests.') : t('There are no open requests.'),
    waiting: t('No requests are waiting for a decision.'),
    closed: t('No requests are finished yet.'),
    all: t('There are no requests yet.'),
  };

  return (
    <>
      <PageTitle title={t('Blood requests')}>{isHospital && <ButtonLink to="/requests/new">{t('Request blood')}</ButtonLink>}</PageTitle>
      <p className="-mt-3 mb-5 max-w-3xl text-slate-700">
        {isHospital
          ? user.hospital
            ? rich('Requests from {hospital}. Open one to follow it, cancel it, or confirm that the blood arrived.', { hospital: <bdi>{user.hospital}</bdi> })
            : t('Requests from your hospital. Open one to follow it, cancel it, or confirm that the blood arrived.')
          : t('Requests from every hospital. The most urgent is at the top, and among equals the one that has waited longest.')}
      </p>

      <FilterLinks
        label={t('Which requests to show')}
        options={options}
        current={view}
        onChange={(value) => setParams(value === 'open' ? {} : { view: value })}
      />

      <div className="mt-4">
        {list.error && <Alert>{list.error}</Alert>}
        {list.data && (
          <>
            <p className="mb-2 text-sm text-slate-700" role="status">
              {list.data.total === 1 ? t('1 request.') : t('{n} requests.', { n: list.data.total })}
            </p>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-start text-sm">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th scope="col" className="px-4 py-3">{t('Request')}</th>
                    {!isHospital && <th scope="col" className="px-4 py-3">{t('Hospital')}</th>}
                    <th scope="col" className="px-4 py-3">{t('Patient no.')}</th>
                    <th scope="col" className="px-4 py-3">{t('Blood')}</th>
                    <th scope="col" className="px-4 py-3">{t('Urgency')}</th>
                    <th scope="col" className="px-4 py-3">{t('Needed by')}</th>
                    <th scope="col" className="px-4 py-3">{t('Status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {list.data.items.map((request) => (
                    <tr key={request.id} className="border-t border-slate-200 align-top">
                      <td className="px-4 py-3">
                        <Link to={`/requests/${request.id}`} className="whitespace-nowrap font-medium tabular-nums text-blue-800 underline">
                          {request.number}
                        </Link>
                        <span className="block whitespace-nowrap text-xs text-slate-600">{formatDateTime(request.createdAt)}</span>
                      </td>
                      {!isHospital && (
                        <td className="px-4 py-3">
                          <bdi>{request.hospital}</bdi>
                          <bdi className="block text-xs text-slate-600">{request.hospitalCity}</bdi>
                        </td>
                      )}
                      <td className="px-4 py-3 tabular-nums">
                        <bdi dir="ltr">{request.patientRef}</bdi>
                        <span className="block text-xs text-slate-600">{t(REQUEST_REASONS[request.reason] ?? request.reason)}</span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span dir="ltr" className="inline-block"><BloodBadge group={request.bloodGroup} /> <span className="tabular-nums">× {request.unitsRequested}</span></span>
                        {request.unitsApproved !== null && request.unitsApproved !== request.unitsRequested && (
                          <span className="block text-xs text-slate-600">{t('{n} approved', { n: request.unitsApproved })}</span>
                        )}
                      </td>
                      <td className="px-4 py-3"><UrgencyChip urgency={request.urgency} /></td>
                      <td className="whitespace-nowrap px-4 py-3">{formatDate(request.neededBy)}</td>
                      <td className="px-4 py-3"><RequestChip status={request.status} /></td>
                    </tr>
                  ))}
                  {list.data.items.length === 0 && (
                    <tr>
                      <td colSpan={isHospital ? 6 : 7} className="px-4 py-8 text-center text-slate-600">
                        {empty[view]}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <Pager
              page={page}
              total={list.data.total}
              pageSize={list.data.pageSize}
              onChange={(next) => setParams({ ...(view === 'open' ? {} : { view }), page: String(next) })}
            />
          </>
        )}
      </div>
    </>
  );
}
