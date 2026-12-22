// Admin > Overview: is the system well, how much is in it, and what
// happened lately. The first screen of the admin control panel.
import { t } from '../../lib/i18n';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ROLE_LABELS, type Role } from '../../api';
import { ActivityTable, AdminNav, HealthChip } from '../../components/admin';
import { Chip } from '../../components/supply';
import { Alert, Button, Card, Figure, Figures, PageTitle } from '../../components/ui';
import { CircleCheck, CirclePause, Megaphone } from 'lucide-react';
import { durationText, sizeText, type AdminOverview } from '../../lib/admin';
import { REPO_URL } from '../../lib/brand';
import { formatDate, formatDateTime } from '../../lib/format';
import { useLoad } from '../../lib/hooks';

const ROLE_ORDER: Role[] = ['SUPER_ADMIN', 'BANK_STAFF', 'LAB_TECH', 'HOSPITAL_STAFF', 'AUDITOR', 'DONOR'];

/** One part of the system: its name, whether it answers, and a few facts. */
function Part({ name, ok, problem, facts }: { name: string; ok: boolean; problem?: string | null; facts: [string, ReactNode][] }) {
  return (
    // One cell of the health panel. A part that is not answering says so with its chip and a line of words.
    <li className="bg-white px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{name}</h3>
        <HealthChip ok={ok} />
      </div>
      {problem && <p className="mt-2 text-sm font-medium text-red-800">{problem}</p>}
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        {facts.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-slate-600">{label}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>
    </li>
  );
}

export function AdminOverviewPage() {
  const overview = useLoad<AdminOverview>('/admin/overview');
  const data = overview.data;

  return (
    <>
      <PageTitle title={t('Admin control panel')} tabTitle={t('Admin')}>
        <Button variant="secondary" onClick={overview.reload}>
          {t('Check again')}
        </Button>
      </PageTitle>
      <AdminNav />
      {overview.error && <Alert>{overview.error}</Alert>}
      {!data && !overview.error && <p className="text-slate-600">{t('Checking the system…')}</p>}

      {data && (
        <div className="space-y-8">
          <section aria-labelledby="health-title">
            <h2 id="health-title" className="mb-1 text-lg font-semibold">
              {t('System health')}
            </h2>
            <p className="mb-3 text-sm text-slate-600" role="status">
              {t('Checked {when}.', { when: formatDateTime(data.health.checkedAt) })}{' '}
              {data.health.database.ok && data.health.idService.ok ? t('Every part is answering.') : t('One part needs attention.')}
            </p>
            <ul className="grid grid-cols-1 gap-px overflow-hidden rounded-2xl bg-slate-200 ring-1 ring-slate-200 md:grid-cols-3">
              <Part
                name={t('Website and API')}
                ok={data.health.api.ok}
                facts={[
                  [
                    t('Version'),
                    data.health.api.version ? (
                      <a href={`${REPO_URL}/commit/${data.health.api.version}`} className="font-mono text-blue-800 underline" rel="noreferrer">
                        {data.health.api.version.slice(0, 7)}
                      </a>
                    ) : (
                      t('Not set (a development copy)')
                    ),
                  ],
                  [t('Running for'), <bdi>{durationText(data.health.api.uptimeSeconds)}</bdi>],
                  [t('Memory in use'), <bdi dir="ltr">{data.health.api.memoryMb} MB</bdi>],
                ]}
              />
              <Part
                name={t('Database')}
                ok={data.health.database.ok}
                problem={data.health.database.problem}
                facts={[
                  [t('Answered in'), data.health.database.ms === null ? '–' : <bdi dir="ltr">{data.health.database.ms} ms</bdi>],
                  [t('Size on disk'), <bdi dir="ltr">{sizeText(data.health.database.sizeBytes)}</bdi>],
                ]}
              />
              <Part
                name={t('ID service (NADRA check)')}
                ok={data.health.idService.ok}
                problem={data.health.idService.problem}
                facts={[[t('Answered in'), data.health.idService.ms === null ? '–' : <bdi dir="ltr">{data.health.idService.ms} ms</bdi>]]}
              />
            </ul>
          </section>

          <section aria-labelledby="site-title">
            <h2 id="site-title" className="mb-3 text-lg font-semibold">
              {t('The public site right now')}
            </h2>
            <ul className="grid grid-cols-1 gap-px overflow-hidden rounded-2xl bg-slate-200 ring-1 ring-slate-200 sm:grid-cols-2">
              <li className="flex flex-wrap items-center justify-between gap-2 bg-white px-5 py-4">
                <span className="font-medium">{t('Announcement on every page')}</span>
                {data.site.announcementOn ? (
                  <Chip tone="blue" icon={Megaphone}>{t('Showing')}</Chip>
                ) : (
                  <Chip tone="grey" icon={CirclePause}>{t('Off')}</Chip>
                )}
              </li>
              <li className="flex flex-wrap items-center justify-between gap-2 bg-white px-5 py-4">
                <span className="font-medium">{t('New accounts (sign-up)')}</span>
                {data.site.registrationOpen ? (
                  <Chip tone="green" icon={CircleCheck}>{t('Open')}</Chip>
                ) : (
                  <Chip tone="amber" icon={CirclePause}>{t('Paused')}</Chip>
                )}
              </li>
            </ul>
            <p className="mt-2 text-sm">
              <Link to="/admin/settings" className="font-medium text-blue-800 underline">
                {t('Change these in Site settings')}
              </Link>
            </p>
          </section>

          <section aria-labelledby="day-title">
            <h2 id="day-title" className="mb-1 text-lg font-semibold">
              {t('The last 24 hours')}
            </h2>
            <p className="mb-3 text-sm text-slate-600">{t('Each number opens the lines behind it in the activity log.')}</p>
            <Figures wide={5}>
              <Figure to="/activity?group=SIGN_IN" count={data.lastDay.signIns} label={t('Sign-ins')} />
              <Figure
                to="/activity?group=SIGN_IN&problems=1"
                count={data.lastDay.failedSignIns + data.lastDay.refusedSignIns}
                label={t('Sign-ins refused')}
                note={t('Wrong password, or account off')}
                alert
              />
              <Figure to="/activity?q=identity+check" count={data.lastDay.identityFailures} label={t('Identity checks failed')} note={t('Card details that did not match')} alert />
              <Figure to="/activity?q=REGISTER" count={data.lastDay.newAccounts} label={t('New accounts')} />
              <Figure to="/activity?group=ADMIN" count={data.lastDay.adminChanges} label={t('Admin changes')} />
            </Figures>
          </section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card title={t('Accounts')}>
              <table className="w-full text-start text-sm">
                <caption className="sr-only">{t('Accounts by role')}</caption>
                <thead className="text-slate-600">
                  <tr>
                    <th scope="col" className="pb-2 font-medium">{t('Role')}</th>
                    <th scope="col" className="pb-2 text-end font-medium">{t('Accounts')}</th>
                  </tr>
                </thead>
                <tbody>
                  {ROLE_ORDER.map((role) => (
                    <tr key={role} className="border-t border-slate-200">
                      <th scope="row" className="py-2 font-normal">
                        <Link to={`/admin/accounts?role=${role}`} className="font-medium text-blue-800 underline">
                          {t(ROLE_LABELS[role])}
                        </Link>
                      </th>
                      <td className="py-2 text-end tabular-nums">{data.accounts.byRole[role].toLocaleString('en-GB')}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 font-semibold">
                    <th scope="row" className="py-2">{t('All accounts')}</th>
                    <td className="py-2 text-end tabular-nums">{data.accounts.total.toLocaleString('en-GB')}</td>
                  </tr>
                </tfoot>
              </table>
              <p className="mt-3 text-sm text-slate-700">
                <Link to="/admin/accounts?role=ALL&status=OFF" className="font-medium text-blue-800 underline">
                  {t('{n} turned off', { n: data.accounts.off })}
                </Link>
                {' · '}
                <Link to="/admin/accounts?role=ALL&status=WAITING" className="font-medium text-blue-800 underline">
                  {t('{n} with no password yet', { n: data.accounts.waiting })}
                </Link>
              </p>
            </Card>

            <Card title={t('Sign-ins, day by day')}>
              <table className="w-full text-start text-sm">
                <caption className="sr-only">{t('Sign-ins on each of the last seven days, Pakistan time')}</caption>
                <thead className="text-slate-600">
                  <tr>
                    <th scope="col" className="pb-2 font-medium">{t('Day')}</th>
                    <th scope="col" className="pb-2 text-end font-medium">{t('Signed in')}</th>
                    <th scope="col" className="pb-2 text-end font-medium">{t('Refused')}</th>
                  </tr>
                </thead>
                <tbody>
                  {[...data.signInsByDay].reverse().map((day, index) => (
                    <tr key={day.day} className="border-t border-slate-200">
                      <th scope="row" className="py-2 font-normal">
                        {formatDate(day.day)}
                        {index === 0 && <span className="text-slate-600"> {t('(today)')}</span>}
                      </th>
                      <td className="py-2 text-end tabular-nums">{day.ok}</td>
                      <td className={`py-2 text-end tabular-nums ${day.failed > 0 ? 'font-semibold' : 'text-slate-500'}`}>{day.failed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-sm text-slate-600">
                {t('A day with many refused sign-ins and few successful ones can mean someone is guessing passwords.')}
              </p>
            </Card>
          </div>

          <section aria-labelledby="records-title">
            <h2 id="records-title" className="mb-3 text-lg font-semibold">
              {t('What PCBB holds')}
            </h2>
            <Figures wide={6}>
              <Figure to="/admin/hospitals" count={data.records.hospitals} label={t('Hospitals')} />
              <Figure to="/donors" count={data.records.donors} label={t('Donors')} />
              <Figure to="/donors" count={data.records.donations} label={t('Donations')} />
              <Figure to="/stock?view=all" count={data.records.bags} label={t('Blood bags')} />
              <Figure to="/requests?view=all" count={data.records.requests} label={t('Hospital requests')} />
              <Figure to="/activity" count={data.records.auditLines} label={t('Activity log lines')} />
            </Figures>
          </section>

          <section aria-labelledby="changes-title">
            <h2 id="changes-title" className="mb-3 text-lg font-semibold">
              {t('Latest admin changes')}
            </h2>
            <ActivityTable lines={data.recentChanges} linkPeople empty={t('Nothing has been changed from the admin panel yet.')} />
            <p className="mt-2 text-sm">
              <Link to="/activity?group=ADMIN" className="font-medium text-blue-800 underline">
                {t('All admin changes in the activity log')}
              </Link>
            </p>
          </section>

          <Card title={t('What is managed outside this panel')}>
            <p className="text-sm text-slate-700">
              {t('This panel manages what is inside PCBB. The server it runs on is managed in two other places: new versions go live from GitHub, and the server, its backups and its logs are in the AWS console.')}
            </p>
            <ul className="mt-3 list-disc space-y-1 ps-5 text-sm">
              <li>
                <a href={`${REPO_URL}/blob/main/docs/cloud/OPERATIONS.md`} className="font-medium text-blue-800 underline" rel="noreferrer">
                  {t('Running PCBB day to day')}
                </a>
                {t(': restart, roll back, backups, logs, and what to do when a part above is not answering')}
              </li>
              <li>
                <a href={`${REPO_URL}/actions`} className="font-medium text-blue-800 underline" rel="noreferrer">
                  {t('Deploys on GitHub Actions')}
                </a>
                {t(': every version that went live, and whether its checks passed')}
              </li>
            </ul>
          </Card>
        </div>
      )}
    </>
  );
}
