// Alerts, seen from both sides.
//
// A donor sees the alerts sent to them and answers with one tap: "I can
// come" or "Not this time". The blood bank sees every alert it sent, with
// the answers counted.
import { rich, t } from '../lib/i18n';
import { ltr } from '../lib/compatibility';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BellRing } from 'lucide-react';
import { api, errorMessage, URGENCY_LABELS, type Page } from '../api';
import { useAuth } from '../auth';
import { AlertStateChip, answersText, ResponseChip } from '../components/matching';
import { FilterLinks, Pager, UrgencyChip } from '../components/supply';
import { Alert, BloodBadge, Button, ButtonLink, Card, PageTitle } from '../components/ui';
import { formatDateTime } from '../lib/format';
import { useLoad } from '../lib/hooks';
import { canSendAlerts, donors, isDonorAccount, type AlertSummary, type OwnAlert, type OwnAlerts } from '../lib/matching';

// ============================================================ For the donor

/** One alert that is still asking, with the two answers as large buttons. */
function OpenAlert({ alert, onAnswered }: { alert: OwnAlert; onAnswered: (next: OwnAlert) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const emergency = alert.urgency === 'EMERGENCY';

  async function answer(response: 'COMING' | 'DECLINED') {
    setError('');
    setBusy(true);
    try {
      onAnswered(await api<OwnAlert>(`/alerts/mine/${alert.id}/respond`, { method: 'POST', body: { response } }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className={`rounded-xl border bg-white p-5 ${emergency ? 'border-red-300 border-s-4 border-s-red-700' : 'border-amber-300 border-s-4 border-s-amber-600'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <UrgencyChip urgency={alert.urgency} />
        <span className="text-sm text-slate-600">{t('Sent {when}', { when: formatDateTime(alert.sentAt) })}</span>
      </div>
      <h3 className="mt-2 text-xl font-bold">
        {emergency ? t('{group} blood is needed now', { group: ltr(alert.bloodGroup) }) : t('{group} blood is needed today', { group: ltr(alert.bloodGroup) })}
      </h3>
      <p className="mt-1 text-slate-800">
        <bdi>{alert.place}, {alert.city}</bdi>
      </p>
      <p className="mt-1 text-sm text-slate-600">{t('Your blood group can help this patient. This alert is open until {when}.', { when: formatDateTime(alert.expiresAt) })}</p>

      {error && <div className="mt-3"><Alert>{error}</Alert></div>}

      <div className="mt-4" role="status">
        {alert.donated ? (
          <Alert kind="success">
            <strong>{t('You gave blood. Thank you.')}</strong> {t('It is tested first and then goes to a patient who needs it.')}
          </Alert>
        ) : alert.response === 'COMING' ? (
          <Alert kind="success">
            <strong>{t('You said you can come. Thank you.')}</strong>{' '}
            {rich('Go to {place} or the blood bank today and bring your CNIC card.', { place: <bdi>{alert.place}</bdi> })}
            {alert.byStaff ? ` ${t('The blood bank noted this after speaking to you.')}` : ''}
          </Alert>
        ) : alert.response === 'DECLINED' ? (
          <Alert kind="info">{t('You said you cannot come this time. That is fine, and thank you for answering.')}</Alert>
        ) : null}
      </div>

      {!alert.donated && (
        <div className="mt-4 flex flex-wrap gap-3">
          {alert.response !== 'COMING' && (
            <Button disabled={busy} onClick={() => answer('COMING')}>
              {t('I can come')}
            </Button>
          )}
          {alert.response !== 'DECLINED' && (
            <Button variant="secondary" disabled={busy} onClick={() => answer('DECLINED')}>
              {alert.response === 'COMING' ? t('I cannot come after all') : t('Not this time')}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

function MyAlerts() {
  const { data, error, put } = useLoad<OwnAlerts>('/alerts/mine');
  const [saving, setSaving] = useState(false);
  const [switchError, setSwitchError] = useState('');
  const [switchNote, setSwitchNote] = useState('');

  async function setAlerts(on: boolean) {
    if (!data) return;
    setSwitchError('');
    setSwitchNote('');
    setSaving(true);
    try {
      const saved = await api<{ emergencyAlerts: boolean }>('/alerts/preferences', { method: 'PUT', body: { emergencyAlerts: on } });
      put({ ...data, emergencyAlerts: saved.emergencyAlerts });
      setSwitchNote(saved.emergencyAlerts ? t('Alerts are on.') : t('Alerts are off. You will not be asked.'));
    } catch (e) {
      setSwitchError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageTitle title={t('Alerts')} />
      <p className="-mt-3 mb-6 max-w-2xl text-slate-700">
        {t('When blood of a group you can give is needed urgently near you, the blood bank asks you here.')}
      </p>
      {error && <Alert>{error}</Alert>}
      {data && !data.hasDonorRecord && <Alert kind="info">{t('There is no donor record linked to this account yet, so no alerts can be sent to it.')}</Alert>}
      {data && data.hasDonorRecord && (
        <div className="space-y-8">
          <section aria-labelledby="open-alerts">
            <h2 id="open-alerts" className="mb-3 text-lg font-semibold">
              {t('Asking now')}
            </h2>
            {data.open.length === 0 ? (
              <p className="rounded-xl border border-slate-200 bg-white p-5 text-slate-700">
                {t('Nobody needs your help right now.')}{' '}
                {data.emergencyAlerts ? t('An alert appears here when someone does.') : t('Alerts are switched off, so you will not be asked.')}
              </p>
            ) : (
              <ul className="space-y-4">
                {data.open.map((alert) => (
                  <OpenAlert key={alert.id} alert={alert} onAnswered={(next) => put({ ...data, open: data.open.map((a) => (a.id === next.id ? next : a)) })} />
                ))}
              </ul>
            )}
          </section>

          <Card title={t('Your choice')}>
            <label className="flex min-h-11 cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                className="mt-1 h-5 w-5"
                checked={data.emergencyAlerts}
                disabled={saving}
                onChange={(e) => setAlerts(e.target.checked)}
              />
              <span>
                <span className="block font-semibold">{t('Send me emergency alerts')}</span>
                <span className="block text-sm text-slate-700">
                  {t('You are asked only when you may donate (12 weeks after your last donation), and at most once a day. An alert names the blood group and the hospital, never the patient.')}
                </span>
              </span>
            </label>
            <div role="status" className="mt-2 text-sm">
              {switchNote && <span className="font-medium text-green-800">{switchNote}</span>}
            </div>
            {switchError && <Alert>{switchError}</Alert>}
          </Card>

          {data.past.length > 0 && (
            <section aria-labelledby="past-alerts">
              <h2 id="past-alerts" className="mb-3 text-lg font-semibold">
                {t('Earlier alerts')}
              </h2>
              <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white text-sm">
                {data.past.map((alert) => (
                  <li key={alert.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
                    <BloodBadge group={alert.bloodGroup} />
                    <span className="flex-1">
                      <bdi>{alert.place}, {alert.city}</bdi>
                      <span className="block text-xs text-slate-600">
                        {formatDateTime(alert.sentAt)} · {t(URGENCY_LABELS[alert.urgency])}{alert.endedBecause ? ` · ${t(alert.endedBecause)}` : ''}
                      </span>
                    </span>
                    {alert.donated ? <span className="font-semibold text-green-800">{t('You gave blood')}</span> : <ResponseChip response={alert.response} />}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </>
  );
}

// ======================================================= For the blood bank

const VIEWS = ['open', 'closed', 'all'] as const;
type View = (typeof VIEWS)[number];

function AlertList() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const view = (VIEWS as readonly string[]).includes(params.get('view') ?? '') ? (params.get('view') as View) : 'open';
  const page = Number(params.get('page') ?? 1);
  const list = useLoad<Page<AlertSummary> & { open: number }>(`/alerts?view=${view}&page=${page}`);
  if (!user) return null;
  const empty: Record<View, string> = {
    open: t('No alert is asking donors right now.'),
    closed: t('No alerts have finished yet.'),
    all: t('No alerts have been sent yet.'),
  };

  return (
    <>
      <PageTitle title={t('Donor alerts')}>
        {canSendAlerts(user.role) && (
          <ButtonLink to="/alerts/new">
            <BellRing className="h-4 w-4" aria-hidden="true" />
            {t('Alert donors')}
          </ButtonLink>
        )}
      </PageTitle>
      <p className="-mt-3 mb-5 max-w-3xl text-slate-700">
        {t('Calls to donors nearby whose blood is safe for the patient. An emergency request that the shelf cannot cover sends one by itself.')}
      </p>

      <FilterLinks
        label={t('Which alerts to show')}
        options={[
          { value: 'open', label: t('Asking now'), count: list.data?.open },
          { value: 'closed', label: t('Finished') },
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
              {list.data.total === 1 ? t('1 alert.') : t('{n} alerts.', { n: list.data.total })}
            </p>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-start text-sm">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th scope="col" className="px-4 py-3">{t('Alert')}</th>
                    <th scope="col" className="px-4 py-3">{t('Blood needed')}</th>
                    <th scope="col" className="px-4 py-3">{t('Where')}</th>
                    <th scope="col" className="px-4 py-3">{t('Donors')}</th>
                    <th scope="col" className="px-4 py-3">{t('State')}</th>
                  </tr>
                </thead>
                <tbody>
                  {list.data.items.map((alert) => (
                    <tr key={alert.id} className="border-t border-slate-200 align-top">
                      <td className="px-4 py-3">
                        <Link to={`/alerts/${alert.id}`} className="whitespace-nowrap font-medium tabular-nums text-blue-800 underline">
                          {alert.number}
                        </Link>
                        <span className="block whitespace-nowrap text-xs text-slate-600">{formatDateTime(alert.sentAt)}</span>
                        <span className="block text-xs text-slate-600">{alert.automatic ? t('Sent automatically') : t('By {name}', { name: alert.sentBy ?? '' })}</span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <BloodBadge group={alert.bloodGroup} /> <span className="tabular-nums">× {alert.unitsNeeded}</span>
                        <span className="mt-1 block">
                          <UrgencyChip urgency={alert.urgency} />
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <bdi>{alert.place}</bdi>
                        <span className="block text-xs text-slate-600">{t(alert.city)}</span>
                        {alert.request && (
                          <Link to={`/requests/${alert.request.id}`} className="block whitespace-nowrap text-xs tabular-nums text-blue-800 underline">
                            {alert.request.number}
                          </Link>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-semibold tabular-nums">{t('{donors} asked', { donors: donors(alert.counts.alerted) })}</span>
                        <span className="block text-xs text-slate-600">{answersText(alert.counts)}</span>
                        {alert.counts.donated > 0 && <span className="block text-xs font-semibold text-green-800">{t('{n} gave blood', { n: alert.counts.donated })}</span>}
                      </td>
                      <td className="px-4 py-3">
                        <AlertStateChip open={alert.open} endedBecause={alert.endedBecause} />
                      </td>
                    </tr>
                  ))}
                  {list.data.items.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-600">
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

export function Alerts() {
  const { user } = useAuth();
  if (!user) return null;
  return isDonorAccount(user.role) ? <MyAlerts /> : <AlertList />;
}
