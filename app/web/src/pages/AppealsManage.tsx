// The blood bank's overview of the public board: every appeal, who posted
// it, and which ones people have reported. Opening one shows the reports
// and the button to take it down.
import { Link, useSearchParams } from 'react-router-dom';
import { URGENCY_LABELS } from '../api';
import { AppealStateChip } from '../components/appeals';
import { FilterLinks, Pager } from '../components/supply';
import { Alert, BloodBadge, ButtonLink, PageTitle } from '../components/ui';
import type { ManagedAppeal } from '../lib/appeals';
import { formatDate, formatDateTime } from '../lib/format';
import { useLoad } from '../lib/hooks';

const VIEWS = ['open', 'reported', 'ended', 'removed', 'all'] as const;
type View = (typeof VIEWS)[number];
interface Managed {
  total: number;
  page: number;
  pageSize: number;
  reported: number;
  items: ManagedAppeal[];
}

const EMPTY: Record<View, string> = {
  open: 'There are no open appeals.',
  reported: 'No open appeal has been reported.',
  ended: 'No appeal has ended yet.',
  removed: 'No appeal has been taken down.',
  all: 'There are no appeals yet.',
};

export function AppealsManage() {
  const [params, setParams] = useSearchParams();
  const view = (VIEWS as readonly string[]).includes(params.get('view') ?? '') ? (params.get('view') as View) : 'open';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const list = useLoad<Managed>(`/appeals/manage?view=${view}&page=${page}`);

  return (
    <>
      <PageTitle title="Public appeals">
        <ButtonLink to="/appeals" variant="secondary">
          See the public board
        </ButtonLink>
      </PageTitle>
      <p className="-mt-3 mb-5 max-w-3xl text-slate-700">
        Appeals for donors posted by verified people and hospitals. Open one to read its reports or to take it down.
      </p>

      <FilterLinks
        label="Which appeals to show"
        options={[
          { value: 'open', label: 'Open' },
          { value: 'reported', label: 'Reported', count: list.data?.reported, alert: true },
          { value: 'ended', label: 'Ended' },
          { value: 'removed', label: 'Taken down' },
          { value: 'all', label: 'All' },
        ]}
        current={view}
        onChange={(value) => setParams(value === 'open' ? {} : { view: value })}
      />

      <div className="mt-4">
        {list.error && <Alert>{list.error}</Alert>}
        {list.data && (
          <>
            <p className="mb-2 text-sm text-slate-700" role="status">
              {list.data.total} {list.data.total === 1 ? 'appeal' : 'appeals'}.
            </p>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th scope="col" className="px-4 py-3">Appeal</th>
                    <th scope="col" className="px-4 py-3">Blood</th>
                    <th scope="col" className="px-4 py-3">Where</th>
                    <th scope="col" className="px-4 py-3">Posted by</th>
                    <th scope="col" className="px-4 py-3">Needed by</th>
                    <th scope="col" className="px-4 py-3">Donors</th>
                    <th scope="col" className="px-4 py-3">Reports</th>
                    <th scope="col" className="px-4 py-3">State</th>
                  </tr>
                </thead>
                <tbody>
                  {list.data.items.map((appeal) => (
                    <tr key={appeal.id} className="border-t border-slate-200 align-top">
                      <td className="px-4 py-3">
                        <Link to={`/appeals/${appeal.id}`} className="whitespace-nowrap font-medium tabular-nums text-blue-800 underline">
                          {appeal.number}
                        </Link>
                        <span className="block whitespace-nowrap text-xs text-slate-600">{formatDateTime(appeal.postedAt)}</span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <BloodBadge group={appeal.bloodGroup} /> <span className="tabular-nums">× {appeal.unitsNeeded}</span>
                        <span className="block text-xs text-slate-600">{URGENCY_LABELS[appeal.urgency]}</span>
                      </td>
                      <td className="px-4 py-3">
                        {appeal.hospitalName}
                        <span className="block text-xs text-slate-600">{appeal.city}</span>
                      </td>
                      <td className="px-4 py-3">
                        {appeal.postedByName}
                        <span className="block text-xs text-slate-600">{appeal.postedBy === 'HOSPITAL' ? 'Hospital staff' : 'Verified person'}</span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">{formatDate(appeal.neededBy)}</td>
                      <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                        {appeal.unitsDonated} gave, {appeal.donorsOffered} offered
                      </td>
                      <td className={`px-4 py-3 tabular-nums ${appeal.reports > 0 ? 'font-bold text-red-800' : 'text-slate-600'}`}>{appeal.reports}</td>
                      <td className="px-4 py-3"><AppealStateChip state={appeal.state} /></td>
                    </tr>
                  ))}
                  {list.data.items.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-600">
                        {EMPTY[view]}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <Pager page={page} total={list.data.total} pageSize={list.data.pageSize} onChange={(next) => setParams({ ...(view === 'open' ? {} : { view }), page: String(next) })} />
          </>
        )}
      </div>
    </>
  );
}
