// Appointments. A donor sees their own visits here: the one ahead and the
// ones behind. Blood bank staff see the day's list for a centre and check
// people in. Auditors may read that list.
import { rich, t } from '../lib/i18n';
import { ltr } from '../lib/compatibility';
import { reasonText } from '../components/DonorRecord';
import { useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { CalendarPlus, MapPin, ScanLine } from 'lucide-react';
import { api, errorMessage, type Centre, type DayList, type MyVisits, type Visit } from '../api';
import { canWorkDesk, useAuth } from '../auth';
import { Alert, BloodBadge, Button, ButtonLink, Card, Field, PageTitle, Select } from '../components/ui';
import { BeforeYouCome, VisitChip } from '../components/visits';
import { formatDate } from '../lib/format';
import { useLoad } from '../lib/hooks';
import { bookingReason, calendarFile, clockText, dayLong, dayShort, saveFile, shiftDay, timeText } from '../lib/visits';

// ------------------------------------------------------- A donor's own visits

function NextVisit({ visit, onChanged }: { visit: Visit; onChanged: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function cancel() {
    setBusy(true);
    setError('');
    try {
      await api(`/appointments/${visit.id}/cancel`, { method: 'POST', body: {} });
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{t('Your next visit')}</h2>
          <p className="mt-2 font-display text-3xl font-bold tracking-tight">{dayLong(visit.day)}</p>
          <p className="mt-1 text-xl font-semibold text-brand-700">
            {t('{from} to {to}', { from: timeText(visit.slot), to: timeText(visit.slotEnds) })}
          </p>
        </div>
        <VisitChip status={visit.status} />
      </div>
      <p className="mt-4 flex items-start gap-2">
        <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-slate-600" aria-hidden="true" />
        <span>
          <span className="block font-semibold"><bdi>{visit.centre.name}</bdi></span>
          <span className="block text-slate-700"><bdi>{visit.centre.address}</bdi></span>
        </span>
      </p>
      <p className="mt-3 text-sm text-slate-600">
        {rich('Appointment {number}', { number: <bdi className="font-medium tabular-nums text-slate-800">{visit.number}</bdi> })}
        {visit.bookedByStaff && <>. {t('Booked for you by the blood bank staff.')}</>}
      </p>

      {error && (
        <div className="mt-4">
          <Alert>{error}</Alert>
        </div>
      )}

      {visit.status === 'ARRIVED' ? (
        <p className="mt-4 text-sm text-slate-700">{t('You are checked in. The staff will call you when a chair is free.')}</p>
      ) : confirming ? (
        // The question is asked in place, next to the visit it is about, with the safe answer as easy to reach as the other.
        <div className="mt-5 rounded-lg border border-amber-300 bg-amber-50 p-4" role="group" aria-label={t('Cancel this visit?')}>
          <p className="font-semibold text-amber-950">{t('Cancel this visit?')}</p>
          <p className="mt-1 text-sm text-amber-950">{t('Your place goes back to other donors. You can book a new visit at any time.')}</p>
          <div className="mt-3 flex flex-wrap gap-3">
            <Button type="button" onClick={cancel} disabled={busy}>
              {busy ? t('Cancelling…') : t('Yes, cancel it')}
            </Button>
            <Button type="button" variant="secondary" onClick={() => setConfirming(false)} disabled={busy}>
              {t('Keep my visit')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-5 flex flex-wrap gap-3">
          <ButtonLink to="/card">{t('Show my donor card')}</ButtonLink>
          {visit.can.move && (
            <ButtonLink to={`/appointments/new?move=${visit.id}`} variant="secondary">
              {t('Change day or time')}
            </ButtonLink>
          )}
          <Button type="button" variant="secondary" onClick={() => saveFile(`pcbb-${visit.number}.ics`, calendarFile(visit), 'text/calendar')}>
            <CalendarPlus className="h-4 w-4" aria-hidden="true" />
            {t('Add to my calendar')}
          </Button>
          {visit.can.cancel && (
            <Button type="button" variant="secondary" onClick={() => setConfirming(true)}>
              {t('Cancel visit')}
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

function MyAppointments() {
  const visits = useLoad<MyVisits>('/appointments/mine');
  // The booking screen hands over what it just did, so this screen can confirm it.
  const done = (useLocation().state ?? {}) as { booked?: string; moved?: string };
  const [cancelled, setCancelled] = useState(false);
  const data = visits.data;

  return (
    <>
      <PageTitle title={t('My appointments')}>{data?.booking.allowed && <ButtonLink to="/appointments/new">{t('Book a visit')}</ButtonLink>}</PageTitle>
      {visits.error && <Alert>{visits.error}</Alert>}
      {!data && !visits.error && <p className="text-slate-600">{t('Loading your appointments…')}</p>}
      {data && (
        <div className="space-y-6">
          <div role="status" className="space-y-3 empty:hidden">
            {data.upcoming && (done.booked === data.upcoming.id || done.moved === data.upcoming.id) && (
              <Alert kind="success">
                <strong>{done.moved ? t('Your visit was changed.') : t('Your visit is booked.')}</strong>{' '}
                {t('{day} at {time}, {centre}. We look forward to seeing you.', { day: dayLong(data.upcoming.day), time: timeText(data.upcoming.slot), centre: data.upcoming.centre.name })}
              </Alert>
            )}
            {cancelled && !data.upcoming && <Alert kind="success">{t('Your visit was cancelled. Thank you for telling us in time.')}</Alert>}
          </div>

          {data.upcoming ? (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <NextVisit
                visit={data.upcoming}
                onChanged={() => {
                  setCancelled(true);
                  visits.reload();
                }}
              />
              <Card title={t('Before you come')}>
                <BeforeYouCome />
              </Card>
            </div>
          ) : (
            <Card>
              <h2 className="text-lg font-semibold">{t('You have no visit booked')}</h2>
              {data.booking.allowed ? (
                <>
                  <p className="mt-1 text-slate-700">{t('Choose a centre, a day and a time. It takes about a minute, and you can change or cancel it later.')}</p>
                  <div className="mt-4">
                    <ButtonLink to="/appointments/new">{t('Book a visit')}</ButtonLink>
                  </div>
                </>
              ) : (
                <p className="mt-1 text-slate-700">{bookingReason(data.booking.reason, reasonText)}.</p>
              )}
            </Card>
          )}

          <section aria-labelledby="past-visits">
            <h2 id="past-visits" className="mb-3 text-lg font-semibold">
              {t('Earlier visits')}
            </h2>
            {data.past.length === 0 ? (
              <p className="text-sm text-slate-600">{t('None yet. Visits you have finished, missed or cancelled are listed here.')}</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-start text-sm">
                  <thead className="bg-slate-100 text-slate-700">
                    <tr>
                      <th scope="col" className="px-4 py-2">{t('Day')}</th>
                      <th scope="col" className="px-4 py-2">{t('Time')}</th>
                      <th scope="col" className="px-4 py-2">{t('Centre')}</th>
                      <th scope="col" className="px-4 py-2">{t('What happened')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.past.map((visit) => (
                      <tr key={visit.id} className="border-t border-slate-200">
                        <td className="whitespace-nowrap px-4 py-2 font-medium">{formatDate(visit.day)}</td>
                        <td className="whitespace-nowrap px-4 py-2 tabular-nums">{timeText(visit.slot)}</td>
                        <td className="px-4 py-2"><bdi>{visit.centre.name}</bdi></td>
                        <td className="px-4 py-2">
                          <VisitChip status={visit.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------- The desk: one day's list

const CENTRE_KEY = 'pcbb.desk-centre';
type Step = 'arrive' | 'undo-arrive' | 'defer' | 'cancel';

function VisitRow({ visit, onDone }: { visit: Visit; onDone: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const name = visit.donor ? ltr(visit.donor.fullName) : t('this donor');

  async function act(step: Step, message: string) {
    setBusy(true);
    setError('');
    try {
      await api(`/appointments/${visit.id}/${step}`, { method: 'POST', body: {} });
      onDone(message);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  const action = (step: Step, label: string, message: string, primary = false) => (
    <Button type="button" variant={primary ? 'primary' : 'secondary'} disabled={busy} onClick={() => act(step, message)} aria-label={`${label}: ${name}`}>
      {label}
    </Button>
  );

  return (
    <tr className="border-t border-slate-200 align-top">
      <td className="whitespace-nowrap px-4 py-3 font-semibold tabular-nums">{timeText(visit.slot)}</td>
      <td className="px-4 py-3">
        {visit.donor ? (
          <>
            <Link to={`/donors/${visit.donor.id}`} className="font-medium text-blue-800 underline">
              <bdi>{visit.donor.fullName}</bdi>
            </Link>
            <bdi dir="ltr" className="block text-slate-600 tabular-nums rtl:text-end">{visit.donor.cnic}</bdi>
          </>
        ) : (
          '–'
        )}
      </td>
      <td className="px-4 py-3">
        <BloodBadge group={visit.donor?.bloodGroup ?? null} />
      </td>
      <td className="px-4 py-3">
        <VisitChip status={visit.status} />
        {visit.arrivedAt && visit.status === 'ARRIVED' && (
          <span className="mt-1 block text-slate-600">
            {t('at {time}', { time: clockText(visit.arrivedAt) })}
            {visit.checkedInWith === 'CARD' ? t(', by card') : ''}
          </span>
        )}
      </td>
      <td className="px-4 py-3">
        <div className="flex flex-wrap gap-2">
          {visit.can.arrive && action('arrive', t('Check in'), t('{name} is checked in.', { name }), true)}
          {visit.can.undoArrive && visit.donor && (
            <Link to={`/donors/${visit.donor.id}`} className="inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700">
              {t('Record donation')}
            </Link>
          )}
          {visit.can.defer && action('defer', t('Did not give'), t('Noted: {name} came but did not give blood today.', { name }))}
          {visit.can.undoArrive && action('undo-arrive', t('Undo check-in'), t('The check-in of {name} was taken back.', { name }))}
          {visit.can.cancel && action('cancel', t('Cancel'), t('The visit of {name} was cancelled.', { name }))}
        </div>
        {error && <p className="mt-2 text-sm font-medium text-red-700">{error}</p>}
      </td>
    </tr>
  );
}

function DayAppointments() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const centres = useLoad<{ centres: Centre[] }>('/appointments/centres');
  const centre = params.get('centre') ?? sessionStorage.getItem(CENTRE_KEY) ?? 'LHE';
  const day = params.get('day');
  const list = useLoad<DayList>(`/appointments?centre=${encodeURIComponent(centre)}${day ? `&day=${day}` : ''}`);
  const [message, setMessage] = useState('');
  const desk = user ? canWorkDesk(user.role) : false;

  function show(next: { centre?: string; day?: string | null }) {
    const to = { centre, day, ...next };
    sessionStorage.setItem(CENTRE_KEY, to.centre);
    setMessage('');
    setParams({ centre: to.centre, ...(to.day ? { day: to.day } : {}) });
  }

  const data = list.data;
  const shown = data?.day ?? day ?? '';
  const counts = data?.counts;
  return (
    <>
      <PageTitle title={t('Appointments')}>
        {desk && (
          <div className="flex flex-wrap gap-3">
            <ButtonLink to="/desk">
              <ScanLine className="h-4 w-4" aria-hidden="true" />
              {t('Scan a donor card')}
            </ButtonLink>
            <ButtonLink to="/appointments/new" variant="secondary">
              {t('Book for a donor')}
            </ButtonLink>
          </div>
        )}
      </PageTitle>

      <div className="flex flex-wrap items-end gap-4">
        <div className="w-full sm:w-72">
          <Select id="centre" label={t('Donation centre')} value={centre} onChange={(e) => show({ centre: e.target.value })}>
            {(centres.data?.centres ?? (data ? [data.centre] : [])).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="w-full sm:w-48">
          <Field id="day" label={t('Day')} type="date" value={shown} onChange={(e) => e.target.value && show({ day: e.target.value })} />
        </div>
        {data && (
          <div role="group" aria-label={t('Move to another day')} className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={() => show({ day: shiftDay(data.day, -1) })}>
              <span aria-hidden="true" className="rtl:hidden">←&nbsp;</span>
              <span aria-hidden="true" className="ltr:hidden">→&nbsp;</span>
              {t('Day before')}
            </Button>
            <Button type="button" variant="secondary" onClick={() => show({ day: null })} disabled={data.day === data.today}>
              {t('Today')}
            </Button>
            <Button type="button" variant="secondary" onClick={() => show({ day: shiftDay(data.day, 1) })}>
              {t('Day after')}
              <span aria-hidden="true" className="rtl:hidden">&nbsp;→</span>
              <span aria-hidden="true" className="ltr:hidden">&nbsp;←</span>
            </Button>
          </div>
        )}
      </div>

      <div className="mt-5 space-y-4">
        {list.error && <Alert>{list.error}</Alert>}
        <div role="status">{message && <Alert kind="success">{message}</Alert>}</div>
        {data && counts && (
          <>
            <h2 className="text-lg font-semibold">
              {dayLong(data.day)}
              {data.day === data.today && <span className="font-normal text-slate-600"> {t('(today)')}</span>}
            </h2>
            {!data.open && <Alert kind="info">{t('The centres are closed on Sundays.')}</Alert>}
            <p className="text-sm text-slate-700">
              {t('{booked} still to come, {arrived} checked in, {donated} gave blood, {deferred} came and did not give, {missed} missed, {cancelled} cancelled.', {
                booked: counts.booked, arrived: counts.arrived, donated: counts.donated, deferred: counts.deferred, missed: counts.missed, cancelled: counts.cancelled,
              })}
            </p>
            {data.items.length === 0 ? (
              <p className="rounded-xl border border-slate-200 bg-white p-6 text-slate-700">
                {t('Nobody is booked at {centre} on {day}.', { centre: ltr(data.centre.name), day: dayShort(data.day) })}
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-start text-sm">
                  <thead className="bg-slate-100 text-slate-700">
                    <tr>
                      <th scope="col" className="px-4 py-2">{t('Time')}</th>
                      <th scope="col" className="px-4 py-2">{t('Donor')}</th>
                      <th scope="col" className="px-4 py-2">{t('Group')}</th>
                      <th scope="col" className="px-4 py-2">{t('Status')}</th>
                      {/* Auditors read the list and have nothing to press, so their last column has no title. */}
                      {desk ? <th scope="col" className="px-4 py-2">{t('What to do')}</th> : <td />}
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((visit) => (
                      <VisitRow
                        key={visit.id}
                        visit={visit}
                        onDone={(text) => {
                          setMessage(text);
                          list.reload();
                        }}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!desk && <p className="text-sm text-slate-600">{t('You can read this list. Checking donors in is for the blood bank staff.')}</p>}
          </>
        )}
      </div>
    </>
  );
}

export function Appointments() {
  const { user } = useAuth();
  if (!user) return null;
  return user.role === 'DONOR' ? <MyAppointments /> : <DayAppointments />;
}
