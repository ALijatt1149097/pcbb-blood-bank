// The blood bank's list of every drive: proposals waiting for an answer,
// drives to come, and those that are over.
import { msg, rich, t } from '../lib/i18n';
import { ltr } from '../lib/compatibility';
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
  waiting: msg('No proposals are waiting for an answer.'),
  upcoming: msg('No drives are planned.'),
  past: msg('No drives are over yet.'),
  all: msg('There are no drives yet.'),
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
      <PageTitle title={t('Manage blood drives')}>
        <div className="flex flex-wrap gap-2">
          <ButtonLink to="/drives" variant="secondary">
            {t('Public list')}
          </ButtonLink>
          {canRunDrives(user.role) && <ButtonLink to="/drives/host">{t('Add a drive')}</ButtonLink>}
        </div>
      </PageTitle>
      <p className="-mt-3 mb-5 max-w-3xl text-slate-700">
        {t('Hosts propose a drive, and the blood bank answers. After the day, mark who came and close the drive with the number of bags.')}
        {counts.data && counts.data.toClose > 0 && (
          <strong className="font-semibold text-amber-900"> {counts.data.toClose === 1 ? t('1 past drive is waiting to be closed.') : t('{n} past drives are waiting to be closed.', { n: counts.data.toClose })}</strong>
        )}
      </p>

      <FilterLinks
        label={t('Which drives to show')}
        options={[
          { value: 'waiting', label: t('Waiting for an answer'), count: counts.data?.waiting, alert: true },
          { value: 'upcoming', label: t('To come'), count: counts.data?.upcoming },
          { value: 'past', label: t('Over'), count: counts.data?.toClose, alert: true },
          { value: 'all', label: t('All') },
        ]}
        current={view}
        onChange={(value) => setParams(value === 'waiting' ? {} : { view: value })}
      />

      <div className="mt-4">
        {list.error && <Alert>{list.error}</Alert>}
        {list.data && (
          <>
            <p className="mb-2 text-sm text-slate-700" role="status">
              {list.data.total === 1 ? t('1 drive.') : t('{n} drives.', { n: list.data.total })}
            </p>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-start text-sm">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th scope="col" className="px-4 py-3">{t('Drive')}</th>
                    <th scope="col" className="px-4 py-3">{t('Host')}</th>
                    <th scope="col" className="px-4 py-3">{t('Day')}</th>
                    <th scope="col" className="px-4 py-3">{t('Places')}</th>
                    <th scope="col" className="px-4 py-3">{t('Status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {list.data.items.map((drive) => (
                    <tr key={drive.id} className="border-t border-slate-200 align-top">
                      <td className="px-4 py-3">
                        <Link to={`/drives/${drive.id}`} className="whitespace-nowrap font-medium tabular-nums text-blue-800 underline">
                          {drive.number}
                        </Link>
                        <span className="block text-xs text-slate-600">{rich('by {name}', { name: <bdi>{drive.proposedBy}</bdi> })}</span>
                      </td>
                      <td className="px-4 py-3">
                        <bdi>{drive.organisation}</bdi>
                        <bdi className="block text-xs text-slate-600">
                          {drive.venue}, {drive.city}
                        </bdi>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        {formatDay(drive.day)}
                        <span className="block text-xs text-slate-600">
                          {t('{from} to {to}', { from: ltr(drive.startTime), to: ltr(drive.endTime) })}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                        {drive.capacity === null ? t('{n} expected', { n: drive.expectedDonors }) : t('{n} of {all}', { n: drive.signedUp, all: drive.capacity })}
                        {drive.bagsCollected !== null && <span className="block text-xs text-slate-600">{t('{n} bags collected', { n: drive.bagsCollected })}</span>}
                      </td>
                      <td className="px-4 py-3"><DriveChip drive={drive} /></td>
                    </tr>
                  ))}
                  {list.data.items.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-600">
                        {t(EMPTY[view])}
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
