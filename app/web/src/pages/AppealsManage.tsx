// The blood bank's overview of the public board: every appeal, who posted
// it, and which ones people have reported. Opening one shows the reports
// and the button to take it down.
import { msg, t } from '../lib/i18n';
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
  open: msg('There are no open appeals.'),
  reported: msg('No open appeal has been reported.'),
  ended: msg('No appeal has ended yet.'),
  removed: msg('No appeal has been taken down.'),
  all: msg('There are no appeals yet.'),
};

export function AppealsManage() {
  const [params, setParams] = useSearchParams();
  const view = (VIEWS as readonly string[]).includes(params.get('view') ?? '') ? (params.get('view') as View) : 'open';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const list = useLoad<Managed>(`/appeals/manage?view=${view}&page=${page}`);

  return (
    <>
      <PageTitle title={t('Public appeals')}>
        <ButtonLink to="/appeals" variant="secondary">
          {t('See the public board')}
        </ButtonLink>
      </PageTitle>
      <p className="-mt-3 mb-5 max-w-3xl text-slate-700">
        {t('Appeals for donors posted by verified people and hospitals. Open one to read its reports or to take it down.')}
      </p>

      <FilterLinks
        label={t('Which appeals to show')}
        options={[
          { value: 'open', label: t('Open') },
          { value: 'reported', label: t('Reported'), count: list.data?.reported, alert: true },
          { value: 'ended', label: t('Ended') },
          { value: 'removed', label: t('Taken down') },
          { value: 'all', label: t('All') },
        ]}
        current={view}
        onChange={(value) => setParams(value === 'open' ? {} : { view: value })}
      />

      <div className="mt-4">
        {list.error && <Alert>{list.error}</Alert>}
        {list.data && (
          <>
            <p className="mb-2 text-sm text-slate-700" role="status">
              {list.data.total === 1 ? t('1 appeal.') : t('{n} appeals.', { n: list.data.total })}
            </p>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-start text-sm">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th scope="col" className="px-4 py-3">{t('Appeal')}</th>
                    <th scope="col" className="px-4 py-3">{t('Blood')}</th>
                    <th scope="col" className="px-4 py-3">{t('Where')}</th>
                    <th scope="col" className="px-4 py-3">{t('Posted by')}</th>
                    <th scope="col" className="px-4 py-3">{t('Needed by')}</th>
                    <th scope="col" className="px-4 py-3">{t('Donors')}</th>
                    <th scope="col" className="px-4 py-3">{t('Reports')}</th>
                    <th scope="col" className="px-4 py-3">{t('State')}</th>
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
                        <span dir="ltr" className="inline-block"><BloodBadge group={appeal.bloodGroup} /> <span className="tabular-nums">× {appeal.unitsNeeded}</span></span>
                        <span className="block text-xs text-slate-600">{t(URGENCY_LABELS[appeal.urgency])}</span>
                      </td>
                      <td className="px-4 py-3">
                        <bdi>{appeal.hospitalName}</bdi>
                        <bdi className="block text-xs text-slate-600">{appeal.city}</bdi>
                      </td>
                      <td className="px-4 py-3">
                        <bdi>{appeal.postedByName}</bdi>
                        <span className="block text-xs text-slate-600">{appeal.postedBy === 'HOSPITAL' ? t('Hospital staff') : t('Verified person')}</span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">{formatDate(appeal.neededBy)}</td>
                      <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                        {t('{gave} gave, {offered} offered', { gave: appeal.unitsDonated, offered: appeal.donorsOffered })}
                      </td>
                      <td className={`px-4 py-3 tabular-nums ${appeal.reports > 0 ? 'font-bold text-red-800' : 'text-slate-600'}`}>{appeal.reports}</td>
                      <td className="px-4 py-3"><AppealStateChip state={appeal.state} /></td>
                    </tr>
                  ))}
                  {list.data.items.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-600">
                        {t(EMPTY[view])}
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
