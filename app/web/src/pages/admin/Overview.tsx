// Admin > Overview: is the system well, how much is in it, and what
// happened lately. The first screen of the admin control panel.
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ROLE_LABELS, type Role } from '../../api';
import { ActivityTable, AdminNav, HealthChip } from '../../components/admin';
import { Chip } from '../../components/supply';
import { Alert, Button, Card, PageTitle } from '../../components/ui';
import { CircleCheck, CirclePause, Megaphone } from 'lucide-react';
import { durationText, sizeText, type AdminOverview } from '../../lib/admin';
import { REPO_URL } from '../../lib/brand';
import { formatDate, formatDateTime } from '../../lib/format';
import { useLoad } from '../../lib/hooks';

const ROLE_ORDER: Role[] = ['SUPER_ADMIN', 'BANK_STAFF', 'LAB_TECH', 'HOSPITAL_STAFF', 'AUDITOR', 'DONOR'];

/** One part of the system: its name, whether it answers, and a few facts. */
function Part({ name, ok, problem, facts }: { name: string; ok: boolean; problem?: string | null; facts: [string, ReactNode][] }) {
  return (
    <li className={`rounded-xl border bg-white p-4 ${ok ? 'border-slate-200' : 'border-red-300 border-l-4 border-l-red-700'}`}>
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

/** A number with what it counts, linking to the list behind it. `alert` marks a number that should be zero. */
function Count({ to, value, label, note, alert = false }: { to: string; value: number; label: string; note?: string; alert?: boolean }) {
  const raised = alert && value > 0;
  return (
    <li>
      <Link
        to={to}
        className={`block h-full rounded-xl border bg-white p-4 hover:border-brand-600 ${raised ? 'border-amber-400 border-l-4 border-l-amber-600' : 'border-slate-200'}`}
      >
        <span className={`block text-3xl font-bold ${value > 0 ? 'text-slate-900' : 'text-slate-500'}`}>{value.toLocaleString('en-GB')}</span>
        <span className="mt-1 block text-sm font-medium text-slate-800">{label}</span>
        {note && <span className="mt-0.5 block text-sm text-slate-600">{note}</span>}
      </Link>
    </li>
  );
}

export function AdminOverviewPage() {
  const overview = useLoad<AdminOverview>('/admin/overview');
  const data = overview.data;

  return (
    <>
      <PageTitle title="Admin control panel" tabTitle="Admin">
        <Button variant="secondary" onClick={overview.reload}>
          Check again
        </Button>
      </PageTitle>
      <AdminNav />
      {overview.error && <Alert>{overview.error}</Alert>}
      {!data && !overview.error && <p className="text-slate-600">Checking the system…</p>}

      {data && (
        <div className="space-y-8">
          <section aria-labelledby="health-title">
            <h2 id="health-title" className="mb-1 text-lg font-semibold">
              System health
            </h2>
            <p className="mb-3 text-sm text-slate-600" role="status">
              Checked {formatDateTime(data.health.checkedAt)}.{' '}
              {data.health.database.ok && data.health.idService.ok ? 'Every part is answering.' : 'One part needs attention.'}
            </p>
            <ul className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <Part
                name="Website and API"
                ok={data.health.api.ok}
                facts={[
                  [
                    'Version',
                    data.health.api.version ? (
                      <a href={`${REPO_URL}/commit/${data.health.api.version}`} className="font-mono text-blue-800 underline" rel="noreferrer">
                        {data.health.api.version.slice(0, 7)}
                      </a>
                    ) : (
                      'Not set (a development copy)'
                    ),
                  ],
                  ['Running for', durationText(data.health.api.uptimeSeconds)],
                  ['Memory in use', `${data.health.api.memoryMb} MB`],
                ]}
              />
              <Part
                name="Database"
                ok={data.health.database.ok}
                problem={data.health.database.problem}
                facts={[
                  ['Answered in', data.health.database.ms === null ? '–' : `${data.health.database.ms} ms`],
                  ['Size on disk', sizeText(data.health.database.sizeBytes)],
                ]}
              />
              <Part
                name="ID service (NADRA check)"
                ok={data.health.idService.ok}
                problem={data.health.idService.problem}
                facts={[['Answered in', data.health.idService.ms === null ? '–' : `${data.health.idService.ms} ms`]]}
              />
            </ul>
          </section>

          <section aria-labelledby="site-title">
            <h2 id="site-title" className="mb-3 text-lg font-semibold">
              The public site right now
            </h2>
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <li className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-4">
                <span className="font-medium">Announcement on every page</span>
                {data.site.announcementOn ? (
                  <Chip tone="blue" icon={Megaphone}>Showing</Chip>
                ) : (
                  <Chip tone="grey" icon={CirclePause}>Off</Chip>
                )}
              </li>
              <li className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-4">
                <span className="font-medium">New accounts (sign-up)</span>
                {data.site.registrationOpen ? (
                  <Chip tone="green" icon={CircleCheck}>Open</Chip>
                ) : (
                  <Chip tone="amber" icon={CirclePause}>Paused</Chip>
                )}
              </li>
            </ul>
            <p className="mt-2 text-sm">
              <Link to="/admin/settings" className="font-medium text-blue-800 underline">
                Change these in Site settings
              </Link>
            </p>
          </section>

          <section aria-labelledby="day-title">
            <h2 id="day-title" className="mb-1 text-lg font-semibold">
              The last 24 hours
            </h2>
            <p className="mb-3 text-sm text-slate-600">Each number opens the lines behind it in the activity log.</p>
            <ul className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <Count to="/activity?group=SIGN_IN" value={data.lastDay.signIns} label="Sign-ins" />
              <Count
                to="/activity?group=SIGN_IN&problems=1"
                value={data.lastDay.failedSignIns + data.lastDay.refusedSignIns}
                label="Sign-ins refused"
                note="Wrong password, or account off"
                alert
              />
              <Count to="/activity?q=identity+check" value={data.lastDay.identityFailures} label="Identity checks failed" note="Card details that did not match" alert />
              <Count to="/activity?q=REGISTER" value={data.lastDay.newAccounts} label="New accounts" />
              <Count to="/activity?group=ADMIN" value={data.lastDay.adminChanges} label="Admin changes" />
            </ul>
          </section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card title="Accounts">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Accounts by role</caption>
                <thead className="text-slate-600">
                  <tr>
                    <th scope="col" className="pb-2 font-medium">Role</th>
                    <th scope="col" className="pb-2 text-right font-medium">Accounts</th>
                  </tr>
                </thead>
                <tbody>
                  {ROLE_ORDER.map((role) => (
                    <tr key={role} className="border-t border-slate-200">
                      <th scope="row" className="py-2 font-normal">
                        <Link to={`/admin/accounts?role=${role}`} className="font-medium text-blue-800 underline">
                          {ROLE_LABELS[role]}
                        </Link>
                      </th>
                      <td className="py-2 text-right tabular-nums">{data.accounts.byRole[role].toLocaleString('en-GB')}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 font-semibold">
                    <th scope="row" className="py-2">All accounts</th>
                    <td className="py-2 text-right tabular-nums">{data.accounts.total.toLocaleString('en-GB')}</td>
                  </tr>
                </tfoot>
              </table>
              <p className="mt-3 text-sm text-slate-700">
                <Link to="/admin/accounts?role=ALL&status=OFF" className="font-medium text-blue-800 underline">
                  {data.accounts.off} turned off
                </Link>
                {' · '}
                <Link to="/admin/accounts?role=ALL&status=WAITING" className="font-medium text-blue-800 underline">
                  {data.accounts.waiting} with no password yet
                </Link>
              </p>
            </Card>

            <Card title="Sign-ins, day by day">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Sign-ins on each of the last seven days, Pakistan time</caption>
                <thead className="text-slate-600">
                  <tr>
                    <th scope="col" className="pb-2 font-medium">Day</th>
                    <th scope="col" className="pb-2 text-right font-medium">Signed in</th>
                    <th scope="col" className="pb-2 text-right font-medium">Refused</th>
                  </tr>
                </thead>
                <tbody>
                  {[...data.signInsByDay].reverse().map((day, index) => (
                    <tr key={day.day} className="border-t border-slate-200">
                      <th scope="row" className="py-2 font-normal">
                        {formatDate(day.day)}
                        {index === 0 && <span className="text-slate-600"> (today)</span>}
                      </th>
                      <td className="py-2 text-right tabular-nums">{day.ok}</td>
                      <td className={`py-2 text-right tabular-nums ${day.failed > 0 ? 'font-semibold' : 'text-slate-500'}`}>{day.failed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-sm text-slate-600">
                A day with many refused sign-ins and few successful ones can mean someone is guessing passwords.
              </p>
            </Card>
          </div>

          <section aria-labelledby="records-title">
            <h2 id="records-title" className="mb-3 text-lg font-semibold">
              What PCBB holds
            </h2>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <Count to="/admin/hospitals" value={data.records.hospitals} label="Hospitals" />
              <Count to="/donors" value={data.records.donors} label="Donors" />
              <Count to="/donors" value={data.records.donations} label="Donations" />
              <Count to="/stock?view=all" value={data.records.bags} label="Blood bags" />
              <Count to="/requests?view=all" value={data.records.requests} label="Hospital requests" />
              <Count to="/activity" value={data.records.auditLines} label="Activity log lines" />
            </ul>
          </section>

          <section aria-labelledby="changes-title">
            <h2 id="changes-title" className="mb-3 text-lg font-semibold">
              Latest admin changes
            </h2>
            <ActivityTable lines={data.recentChanges} linkPeople empty="Nothing has been changed from the admin panel yet." />
            <p className="mt-2 text-sm">
              <Link to="/activity?group=ADMIN" className="font-medium text-blue-800 underline">
                All admin changes in the activity log
              </Link>
            </p>
          </section>

          <Card title="What is managed outside this panel">
            <p className="text-sm text-slate-700">
              This panel manages what is inside PCBB. The server it runs on is managed in two other places: new versions go
              live from GitHub, and the server, its backups and its logs are in the AWS console.
            </p>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
              <li>
                <a href={`${REPO_URL}/blob/main/docs/cloud/OPERATIONS.md`} className="font-medium text-blue-800 underline" rel="noreferrer">
                  Running PCBB day to day
                </a>
                : restart, roll back, backups, logs, and what to do when a part above is not answering
              </li>
              <li>
                <a href={`${REPO_URL}/actions`} className="font-medium text-blue-800 underline" rel="noreferrer">
                  Deploys on GitHub Actions
                </a>
                : every version that went live, and whether its checks passed
              </li>
            </ul>
          </Card>
        </div>
      )}
    </>
  );
}
