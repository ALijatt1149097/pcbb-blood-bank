// The blood bank's list of every drive: proposals waiting for an answer,
// drives to come, and those that are over.
import { Link, useSearchParams } from 'react-router-dom';
import type { Page } from '../api';
import { useAuth } from '../auth';
import { DriveChip } from '../components/drives';
import { FilterLinks, Pager } from '../components/supply';
import { Alert, ButtonLink, PageTitle } from '../components/ui';
import { useLoad } from '../lib/hooks';
import { canRunDrives, formatDay, type DriveCounts, type DriveForHost } from '../lib/outreach';

const VIEWS = ['waiting', 'upcoming', 'past', 'all'] as const;
type View = (typeof VIEWS)[number];
type Row = DriveForHost & { proposedBy: string };

const EMPTY: Record<View, string> = {
  waiting: 'No proposals are waiting for an answer.',
  upcoming: 'No drives are planned.',
  past: 'No drives are over yet.',
  all: 'There are no drives yet.',
};

export function DrivesManage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const view = (VIEWS as readonly string[]).includes(params.get('view') ?? '') ? (params.get('view') as View) : 'waiting';
  const page = Number(params.get('page') ?? 1);
  const list = useLoad<Page<Row>>(`/drives?view=${view}&page=${page}`);
  const counts = useLoad<DriveCounts>('/drives/summary');
  if (!user) return null;

  return (
    <>
      <PageTitle title="Manage blood drives">
        <div className="flex flex-wrap gap-2">
          <ButtonLink to="/drives" variant="secondary">
            Public list
          </ButtonLink>
          {canRunDrives(user.role) && <ButtonLink to="/drives/host">Add a drive</ButtonLink>}
        </div>
      </PageTitle>
      <p className="-mt-3 mb-5 max-w-3xl text-slate-700">
        Hosts propose a drive, and the blood bank answers. After the day, mark who came and close the drive with the number of bags.
        {counts.data && counts.data.toClose > 0 && (
          <strong className="font-semibold text-amber-900"> {counts.data.toClose} past {counts.data.toClose === 1 ? 'drive is' : 'drives are'} waiting to be closed.</strong>
        )}
      </p>

      <FilterLinks
        label="Which drives to show"
        options={[
          { value: 'waiting', label: 'Waiting for an answer', count: counts.data?.waiting, alert: true },
          { value: 'upcoming', label: 'To come', count: counts.data?.upcoming },
          { value: 'past', label: 'Over', count: counts.data?.toClose, alert: true },
          { value: 'all', label: 'All' },
        ]}
        current={view}
        onChange={(value) => setParams(value === 'waiting' ? {} : { view: value })}
      />

      <div className="mt-4">
        {list.error && <Alert>{list.error}</Alert>}
        {list.data && (
          <>
            <p className="mb-2 text-sm text-slate-700" role="status">
              {list.data.total} {list.data.total === 1 ? 'drive' : 'drives'}.
            </p>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th scope="col" className="px-4 py-3">Drive</th>
                    <th scope="col" className="px-4 py-3">Host</th>
                    <th scope="col" className="px-4 py-3">Day</th>
                    <th scope="col" className="px-4 py-3">Places</th>
                    <th scope="col" className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {list.data.items.map((drive) => (
                    <tr key={drive.id} className="border-t border-slate-200 align-top">
                      <td className="px-4 py-3">
                        <Link to={`/drives/${drive.id}`} className="whitespace-nowrap font-medium tabular-nums text-blue-800 underline">
                          {drive.number}
                        </Link>
                        <span className="block text-xs text-slate-600">by {drive.proposedBy}</span>
                      </td>
                      <td className="px-4 py-3">
                        {drive.organisation}
                        <span className="block text-xs text-slate-600">
                          {drive.venue}, {drive.city}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        {formatDay(drive.day)}
                        <span className="block text-xs text-slate-600">
                          {drive.startTime} to {drive.endTime}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                        {drive.capacity === null ? `${drive.expectedDonors} expected` : `${drive.signedUp} of ${drive.capacity}`}
                        {drive.bagsCollected !== null && <span className="block text-xs text-slate-600">{drive.bagsCollected} bags collected</span>}
                      </td>
                      <td className="px-4 py-3"><DriveChip drive={drive} /></td>
                    </tr>
                  ))}
                  {list.data.items.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-600">
                        {EMPTY[view]}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <Pager page={page} total={list.data.total} pageSize={list.data.pageSize} onChange={(next) => setParams({ ...(view === 'waiting' ? {} : { view }), page: String(next) })} />
          </>
        )}
      </div>
    </>
  );
}
