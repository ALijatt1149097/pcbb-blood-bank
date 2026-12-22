// One alert, for the blood bank: what was asked, the words donors got, who
// was asked and what each of them answered. Staff can type in an answer
// taken by phone, and close the alert when enough donors are on their way.
import { t } from '../lib/i18n';
import { serverText } from '../lib/serverWords';
import { ltr } from '../lib/compatibility';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { AlertStateChip, ByStaffNote, ResponseChip } from '../components/matching';
import { Facts, UrgencyChip } from '../components/supply';
import { Alert, BloodBadge, Button, Card, Field, PageTitle } from '../components/ui';
import { formatDateTime } from '../lib/format';
import { useLoad } from '../lib/hooks';
import { canSendAlerts, donors, type AlertDelivery, type AlertDetail as AlertInfo, type AlertResponse } from '../lib/matching';

function Count({ value, label, strong = false }: { value: number; label: string; strong?: boolean }) {
  return (
    <li className="rounded-xl border border-slate-200 bg-white p-4">
      <span className={`block text-3xl font-bold tabular-nums ${strong && value > 0 ? 'text-green-800' : value > 0 ? 'text-slate-900' : 'text-slate-500'}`}>{value}</span>
      <span className="mt-1 block text-sm font-medium text-slate-800">{label}</span>
    </li>
  );
}

export function AlertDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const location = useLocation();
  const { data: alert, error, put } = useLoad<AlertInfo>(`/alerts/${id}`);
  const [message, setMessage] = useState((location.state as { justSent?: boolean } | null)?.justSent ? t('The alert was sent.') : '');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState('');
  const [closing, setClosing] = useState(false);
  const [reason, setReason] = useState('');

  if (error) {
    return (
      <>
        <Alert>{error}</Alert>
        <p className="mt-4">
          <Link to="/alerts" className="font-medium text-blue-800 underline">
            {t('Back to donor alerts')}
          </Link>
        </p>
      </>
    );
  }
  if (!alert || !user) return <p className="text-slate-600">{t('Loading…')}</p>;
  const mayChange = canSendAlerts(user.role) && alert.open;

  async function act(key: string, path: string, body: object, done: string) {
    setActionError('');
    setBusy(key);
    try {
      put(await api<AlertInfo>(path, { method: 'POST', body }));
      setMessage(done);
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setBusy('');
    }
  }

  const record = (delivery: AlertDelivery, response: AlertResponse) =>
    act(
      delivery.id,
      `/alerts/${alert.id}/deliveries/${delivery.id}`,
      { response },
      response === 'NONE' ? t('The answer for {name} was taken back.', { name: ltr(delivery.fullName) }) : response === 'COMING' ? t('Noted: {name} is coming.', { name: ltr(delivery.fullName) }) : t('Noted: {name} cannot come.', { name: ltr(delivery.fullName) }),
    );

  function close(event: FormEvent) {
    event.preventDefault();
    void act('close', `/alerts/${alert!.id}/close`, { reason: reason.trim() || null }, t('The alert is closed. Donors are no longer asked.')).then(() => setClosing(false));
  }

  return (
    <>
      <p className="mb-2 text-sm">
        <Link to="/alerts" className="font-medium text-blue-800 underline">
          <span aria-hidden="true" className="rtl:hidden">← </span>
          <span aria-hidden="true" className="ltr:hidden">→ </span>
          {t('Donor alerts')}
        </Link>
      </p>
      <PageTitle title={t('Alert {number}', { number: ltr(alert.number) })} tabTitle={t('Donor alert')}>
        <span className="flex flex-wrap gap-2">
          <UrgencyChip urgency={alert.urgency} />
          <AlertStateChip open={alert.open} endedBecause={alert.endedBecause} />
        </span>
      </PageTitle>

      <div className="space-y-6">
        <div role="status">{message && <Alert kind="success">{message}</Alert>}</div>
        {actionError && <Alert>{actionError}</Alert>}

        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-5" aria-label={t('Answers so far')}>
          <Count value={alert.counts.alerted} label={t('Donors asked')} />
          <Count value={alert.counts.coming} label={t('Coming')} strong />
          <Count value={alert.counts.declined} label={t('Cannot come')} />
          <Count value={alert.counts.waiting} label={t('No answer yet')} />
          <Count value={alert.counts.donated} label={t('Gave blood since')} strong />
        </ul>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <Card title={t('What was asked')}>
            <Facts
              rows={[
                [t('Blood group'), <BloodBadge group={alert.bloodGroup} />],
                [t('Bags needed'), alert.unitsNeeded],
                [t('Where'), <bdi>{`${alert.place}, ${alert.city}`}</bdi>],
                [t('Sent'), formatDateTime(alert.sentAt)],
                [t('Sent by'), alert.automatic ? t('The system, for an emergency the shelf could not cover') : <bdi>{alert.sentBy}</bdi>],
                [alert.open ? t('Asks until') : t('Would have asked until'), formatDateTime(alert.expiresAt)],
                ...(alert.request
                  ? ([[
                      t('For request'),
                      <Link to={`/requests/${alert.request.id}`} className="tabular-nums text-blue-800 underline">
                        {alert.request.number}
                      </Link>,
                    ]] as [string, ReactNode][])
                  : []),
              ]}
            />
            {mayChange && (
              <div className="mt-5 border-t border-slate-200 pt-4">
                {!closing ? (
                  <Button variant="secondary" onClick={() => setClosing(true)}>
                    {t('Close this alert')}
                  </Button>
                ) : (
                  <form onSubmit={close} className="space-y-3" noValidate>
                    <Field
                      id="close-reason"
                      label={t('Why is it closed? (optional)')}
                      hint={t('For example: enough donors are on their way.')}
                      maxLength={200}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                    <div className="flex flex-wrap gap-3">
                      <Button type="submit" disabled={busy === 'close'}>
                        {busy === 'close' ? t('Closing…') : t('Close the alert')}
                      </Button>
                      <Button type="button" variant="secondary" onClick={() => setClosing(false)}>
                        {t('Keep it open')}
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </Card>

          <Card title={t('The words each donor got')}>
            <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-slate-800">{serverText(alert.message) === alert.message ? <bdi className="block">{alert.message}</bdi> : serverText(alert.message)}</p>
            <p className="mt-3 text-sm text-slate-600">
              {t('Donors with an account see this when they sign in. PCBB sends no text messages yet, so a donor without an account is reached by phone: open their record for the number, then note the answer here.')}
            </p>
          </Card>
        </div>

        <Card title={t('Donors asked ({n})', { n: alert.deliveries.length })}>
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-start text-sm">
              <thead className="bg-slate-100 text-slate-700">
                <tr>
                  <th scope="col" className="px-4 py-2">{t('Donor')}</th>
                  <th scope="col" className="px-4 py-2">{t('Group')}</th>
                  <th scope="col" className="px-4 py-2">{t('City')}</th>
                  <th scope="col" className="px-4 py-2">{t('Answer')}</th>
                  {mayChange && <th scope="col" className="px-4 py-2">{t('Note an answer')}</th>}
                </tr>
              </thead>
              <tbody>
                {alert.deliveries.map((delivery) => (
                  <tr key={delivery.id} className="border-t border-slate-200 align-top">
                    <td className="px-4 py-2">
                      <Link to={`/donors/${delivery.donorId}`} className="font-medium text-blue-800 underline">
                        <bdi>{delivery.fullName}</bdi>
                      </Link>
                      <span className="block text-xs text-slate-600">
                        {delivery.hasAccount ? (delivery.seen ? t('Has seen the alert') : t('Has an account, not seen yet')) : t('No account: reach by phone')}
                      </span>
                    </td>
                    <td className="px-4 py-2">
                      <BloodBadge group={delivery.bloodGroup} />
                    </td>
                    <td className="px-4 py-2"><bdi>{delivery.city}</bdi></td>
                    <td className="px-4 py-2">
                      {delivery.donated ? <span className="font-semibold text-green-800">{t('Gave blood')}</span> : <ResponseChip response={delivery.response} />}
                      {delivery.respondedAt && <span className="block text-xs text-slate-600">{formatDateTime(delivery.respondedAt)}</span>}
                      {delivery.byStaff && <ByStaffNote />}
                    </td>
                    {mayChange && (
                      <td className="px-4 py-2">
                        <div className="flex flex-wrap gap-2">
                          {delivery.response === 'NONE' ? (
                            <>
                              <Button variant="secondary" disabled={busy === delivery.id} onClick={() => record(delivery, 'COMING')} aria-label={t('{name} is coming', { name: delivery.fullName })}>
                                {t('Coming')}
                              </Button>
                              <Button variant="secondary" disabled={busy === delivery.id} onClick={() => record(delivery, 'DECLINED')} aria-label={t('{name} cannot come', { name: delivery.fullName })}>
                                {t('Cannot come')}
                              </Button>
                            </>
                          ) : (
                            delivery.byStaff && (
                              <Button variant="secondary" disabled={busy === delivery.id} onClick={() => record(delivery, 'NONE')} aria-label={t('Take back the answer for {name}', { name: delivery.fullName })}>
                                {t('Take back')}
                              </Button>
                            )
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-sm text-slate-600">
            {t("{donors}, best match first when the alert was sent. Phone numbers are on each donor's own record, and opening a record is written to the audit log.", { donors: donors(alert.deliveries.length) })}
          </p>
        </Card>
      </div>
    </>
  );
}
