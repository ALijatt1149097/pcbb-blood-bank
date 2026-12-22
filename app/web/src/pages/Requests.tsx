// The list of hospital blood requests. A hospital sees its own. The blood
// bank sees every hospital's, with the most urgent at the top.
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
    { value: 'open', label: 'Open', count: open },
    // "Waiting" is the blood bank's to-do list. A hospital has it inside "Open".
    ...(isHospital ? [] : [{ value: 'waiting' as View, label: 'Waiting for a decision', count: counts.data?.pending }]),
    { value: 'closed', label: 'Finished' },
    { value: 'all', label: 'All' },
  ];
  const empty: Record<View, string> = {
    open: isHospital ? 'Your hospital has no open requests.' : 'There are no open requests.',
    waiting: 'No requests are waiting for a decision.',
    closed: 'No requests are finished yet.',
    all: 'There are no requests yet.',
  };

  return (
    <>
      <PageTitle title="Blood requests">{isHospital && <ButtonLink to="/requests/new">Request blood</ButtonLink>}</PageTitle>
      <p className="-mt-3 mb-5 max-w-3xl text-slate-700">
        {isHospital
          ? `Requests from ${user.hospital ?? 'your hospital'}. Open one to follow it, cancel it, or confirm that the blood arrived.`
          : 'Requests from every hospital. The most urgent is at the top, and among equals the one that has waited longest.'}
      </p>

      <FilterLinks
        label="Which requests to show"
        options={options}
        current={view}
        onChange={(value) => setParams(value === 'open' ? {} : { view: value })}
      />

      <div className="mt-4">
        {list.error && <Alert>{list.error}</Alert>}
        {list.data && (
          <>
            <p className="mb-2 text-sm text-slate-700" role="status">
              {list.data.total} {list.data.total === 1 ? 'request' : 'requests'}.
            </p>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th scope="col" className="px-4 py-3">Request</th>
                    {!isHospital && <th scope="col" className="px-4 py-3">Hospital</th>}
                    <th scope="col" className="px-4 py-3">Patient no.</th>
                    <th scope="col" className="px-4 py-3">Blood</th>
                    <th scope="col" className="px-4 py-3">Urgency</th>
                    <th scope="col" className="px-4 py-3">Needed by</th>
                    <th scope="col" className="px-4 py-3">Status</th>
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
                          {request.hospital}
                          <span className="block text-xs text-slate-600">{request.hospitalCity}</span>
                        </td>
                      )}
                      <td className="px-4 py-3 tabular-nums">
                        {request.patientRef}
                        <span className="block text-xs text-slate-600">{REQUEST_REASONS[request.reason] ?? request.reason}</span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <BloodBadge group={request.bloodGroup} /> <span className="tabular-nums">× {request.unitsRequested}</span>
                        {request.unitsApproved !== null && request.unitsApproved !== request.unitsRequested && (
                          <span className="block text-xs text-slate-600">{request.unitsApproved} approved</span>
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
