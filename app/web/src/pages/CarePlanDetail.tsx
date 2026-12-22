// One patient's care plan.
//
//   The hospital     sees the coming transfusions and whether a donor is
//                    ready for each, records a transfusion when it is done,
//                    and changes, pauses or ends the plan.
//   The blood bank   sees the panel of regular donors behind the patient,
//                    whose turn it is, and the best donors to invite.
//
// The hospital is never shown a donor's name. The server leaves the names
// out of its answer, so this screen has nothing to hide.
import { t } from '../lib/i18n';
import { ltr } from '../lib/compatibility';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { checkSchedule, scheduleBody, ScheduleFields, type ScheduleForm, type ScheduleProblems } from '../components/carePlanForm';
import { ByStaffNote, PanelChip, PlanChip, VisitChip } from '../components/matching';
import { Facts } from '../components/supply';
import { Alert, BloodBadge, Button, ButtonLink, Card, Field, PageTitle } from '../components/ui';
import { bags, formatDate, today } from '../lib/format';
import { useLoad } from '../lib/hooks';
import { donors, everyText, type Candidates, type CarePlanDetail as Plan, type PanelMember } from '../lib/matching';

type Act = (key: string, path: string, body: object, done: string, method?: string) => Promise<boolean>;

// ------------------------------------------------------ Hospital: the patient

function HospitalActions({ plan, act, busy }: { plan: Plan; act: Act; busy: string }) {
  const [open, setOpen] = useState<'' | 'visit' | 'edit' | 'end'>('');
  const [givenOn, setGivenOn] = useState(today());
  const [form, setForm] = useState<ScheduleForm>({
    unitsPerVisit: String(plan.unitsPerVisit),
    intervalDays: String(plan.intervalDays),
    nextVisitOn: plan.nextVisitOn,
    notes: plan.notes ?? '',
  });
  const [problems, setProblems] = useState<ScheduleProblems>({});

  async function recordVisit(event: FormEvent) {
    event.preventDefault();
    if (await act('visit', `/care-plans/${plan.id}/visit`, { givenOn }, t('Transfusion on {date} recorded. The next one is planned.', { date: formatDate(givenOn) }))) setOpen('');
  }

  async function saveSchedule(event: FormEvent) {
    event.preventDefault();
    const found = checkSchedule(form);
    setProblems(found);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(first)?.focus();
      return;
    }
    if (await act('edit', `/care-plans/${plan.id}`, scheduleBody(form), t('The schedule was changed.'), 'PUT')) setOpen('');
  }

  const setStatus = (status: 'ACTIVE' | 'PAUSED' | 'ENDED', done: string) =>
    act('status', `/care-plans/${plan.id}/status`, { status }, done).then((ok) => ok && setOpen(''));

  return (
    <Card title={t('For your ward')}>
      {open === '' && (
        <div className="flex flex-wrap gap-3">
          {plan.can.recordVisit && <Button onClick={() => setOpen('visit')}>{t('Record a transfusion')}</Button>}
          {plan.can.recordVisit && (
            <ButtonLink to={`/requests/new?patient=${encodeURIComponent(plan.patientRef)}&group=${encodeURIComponent(plan.bloodGroup)}&bags=${plan.unitsPerVisit}&reason=THALASSAEMIA`} variant="secondary">
              {t('Request blood for this patient')}
            </ButtonLink>
          )}
          {plan.can.edit && (
            <Button variant="secondary" onClick={() => setOpen('edit')}>
              {t('Change the schedule')}
            </Button>
          )}
          {plan.can.pause && (
            <Button variant="secondary" disabled={busy === 'status'} onClick={() => setStatus('PAUSED', t('The plan is paused. Donors have no turns until it starts again.'))}>
              {t('Pause')}
            </Button>
          )}
          {plan.can.resume && (
            <Button disabled={busy === 'status'} onClick={() => setStatus('ACTIVE', t('The plan is running again.'))}>
              {plan.status === 'ENDED' ? t('Start the plan again') : t('Resume')}
            </Button>
          )}
          {plan.can.end && (
            <Button variant="secondary" onClick={() => setOpen('end')}>
              {t('End the plan')}
            </Button>
          )}
        </div>
      )}

      {open === 'visit' && (
        <form onSubmit={recordVisit} className="max-w-sm space-y-4" noValidate>
          <Field
            id="givenOn"
            label={t('Date of the transfusion')}
            hint={t('The next one is then planned {n} days later.', { n: plan.intervalDays })}
            type="date"
            max={today()}
            value={givenOn}
            onChange={(e) => setGivenOn(e.target.value)}
          />
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={busy === 'visit' || !givenOn}>
              {busy === 'visit' ? t('Saving…') : t('Record transfusion')}
            </Button>
            <Button type="button" variant="secondary" onClick={() => setOpen('')}>
              {t('Cancel')}
            </Button>
          </div>
        </form>
      )}

      {open === 'edit' && (
        <form onSubmit={saveSchedule} className="max-w-xl space-y-4" noValidate>
          <ScheduleFields form={form} problems={problems} onChange={setForm} />
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={busy === 'edit'}>
              {busy === 'edit' ? t('Saving…') : t('Save the schedule')}
            </Button>
            <Button type="button" variant="secondary" onClick={() => setOpen('')}>
              {t('Cancel')}
            </Button>
          </div>
        </form>
      )}

      {open === 'end' && (
        <div className="space-y-3 text-sm">
          <p className="text-slate-800">
            {t('Ending the plan sets its regular donors free to be matched with another patient. Do this when the patient no longer comes to this hospital. To stop for a while, pause it instead.')}
          </p>
          <div className="flex flex-wrap gap-3">
            <Button disabled={busy === 'status'} onClick={() => setStatus('ENDED', t('The plan has ended. Its donors were set free.'))}>
              {t('Yes, end the plan')}
            </Button>
            <Button variant="secondary" onClick={() => setOpen('')}>
              {t('Keep the plan')}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

// ------------------------------------------------ Blood bank: the donor panel

function Panel({ plan, act, busy }: { plan: Plan; act: Act; busy: string }) {
  const members = plan.members ?? [];
  const record = (member: PanelMember, status: 'ACTIVE' | 'DECLINED' | 'REMOVED') =>
    act(
      member.id,
      `/care-plans/${plan.id}/panel/${member.id}`,
      { status },
      status === 'ACTIVE' ? t('Noted: {name} said yes.', { name: ltr(member.fullName) }) : status === 'DECLINED' ? t('Noted: {name} said no.', { name: ltr(member.fullName) }) : t('{name} was taken off the panel.', { name: ltr(member.fullName) }),
    );

  return (
    <Card title={t('Regular donors for this patient ({n} of {all})', { n: plan.panel.active, all: plan.panel.needed })}>
      {members.length === 0 ? (
        <p className="text-sm text-slate-700">{t('Nobody has been invited yet.')}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-start text-sm">
            <thead className="bg-slate-100 text-slate-700">
              <tr>
                <th scope="col" className="px-4 py-2">{t('Donor')}</th>
                <th scope="col" className="px-4 py-2">{t('Group')}</th>
                <th scope="col" className="px-4 py-2">{t('Can give from')}</th>
                <th scope="col" className="px-4 py-2">{t('Place on the panel')}</th>
                {plan.can.invite && <th scope="col" className="px-4 py-2">{t('Record')}</th>}
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.id} className="border-t border-slate-200 align-top">
                  <td className="px-4 py-2">
                    <Link to={`/donors/${member.donorId}`} className="font-medium text-blue-800 underline">
                      <bdi>{member.fullName}</bdi>
                    </Link>
                    <span className="block text-xs text-slate-600">
                      <bdi>{member.city}</bdi>{` · ${member.hasAccount ? t('Has an account') : t('No account: reach by phone')}`}
                    </span>
                  </td>
                  <td className="px-4 py-2">
                    <BloodBadge group={member.bloodGroup} />
                    {!member.sameGroup && <span className="mt-1 block text-xs text-slate-600">{t('Safe for {group}', { group: ltr(plan.bloodGroup) })}</span>}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2">{member.nextEligibleOn && member.nextEligibleOn > today() ? formatDate(member.nextEligibleOn) : t('Now')}</td>
                  <td className="px-4 py-2">
                    <PanelChip status={member.status} />
                    {member.byStaff && member.respondedAt && <ByStaffNote />}
                  </td>
                  {plan.can.invite && (
                    <td className="px-4 py-2">
                      <div className="flex flex-wrap gap-2">
                        {member.status === 'INVITED' && (
                          <>
                            <Button variant="secondary" disabled={busy === member.id} onClick={() => record(member, 'ACTIVE')} aria-label={t('{name} said yes', { name: member.fullName })}>
                              {t('Said yes')}
                            </Button>
                            <Button variant="secondary" disabled={busy === member.id} onClick={() => record(member, 'DECLINED')} aria-label={t('{name} said no', { name: member.fullName })}>
                              {t('Said no')}
                            </Button>
                          </>
                        )}
                        {(member.status === 'INVITED' || member.status === 'ACTIVE') && (
                          <Button variant="secondary" disabled={busy === member.id} onClick={() => record(member, 'REMOVED')} aria-label={t('Take {name} off the panel', { name: member.fullName })}>
                            {t('Take off')}
                          </Button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-sm text-slate-600">
        {t('A donor rests 12 weeks between donations, so this schedule needs {donors}: enough for every transfusion, and one in reserve.', { donors: donors(plan.panel.needed) })}
      </p>
    </Card>
  );
}

function Suggested({ plan, act, busy }: { plan: Plan; act: Act; busy: string }) {
  // Asked again after every change to the panel, so an invited donor leaves the list.
  const { data, error } = useLoad<Candidates>(`/care-plans/${plan.id}/candidates?panel=${plan.panel.active + plan.panel.invited}-${plan.members?.length ?? 0}`);
  return (
    <Card title={t('Donors to invite')}>
      {error && <Alert kind="info">{error}</Alert>}
      {data && (
        <>
          <p className="mb-3 text-sm text-slate-700" role="status">
            {data.stillNeeded === 0
              ? t('The panel is full, counting invitations without an answer yet.')
              : data.stillNeeded === 1
                ? t('1 more donor is needed.')
                : t('{n} more donors are needed.', { n: data.stillNeeded })}{' '}
            {data.total === 0
              ? t('No regular donor nearby fits this patient right now.')
              : data.total === 1
                ? t('1 regular donor fits.')
                : t('{n} regular donors fit, best match first.', { n: data.total })}
          </p>
          {data.items.length > 0 && (
            <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
              {data.items.map((donor) => (
                <li key={donor.donorId} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 text-sm">
                  <BloodBadge group={donor.bloodGroup} />
                  <span className="min-w-40 flex-1">
                    <Link to={`/donors/${donor.donorId}`} className="font-medium text-blue-800 underline">
                      <bdi>{donor.fullName}</bdi>
                    </Link>
                    <span className="block text-xs text-slate-600">
                      <bdi>{donor.city}</bdi>
                      {donor.km > 0 ? t(', {km} km away', { km: donor.km }) : ''}
                      {` · ${donor.donations === 0 ? t('Has not given yet') : donor.donations === 1 ? t('Gave 1 time') : t('Gave {n} times', { n: donor.donations })}`}
                      {donor.sameGroup ? '' : ` · ${t('Safe for {group}', { group: ltr(plan.bloodGroup) })}`}
                      {donor.hasAccount ? '' : ` · ${t('No account')}`}
                    </span>
                  </span>
                  <span className="text-xs text-slate-600">
                    {donor.nextEligibleOn && donor.nextEligibleOn > today() ? t('Can give from {date}', { date: formatDate(donor.nextEligibleOn) }) : t('Can give now')}
                  </span>
                  <Button
                    variant="secondary"
                    disabled={busy === donor.donorId}
                    onClick={() => act(donor.donorId, `/care-plans/${plan.id}/panel`, { donorId: donor.donorId }, t('{name} was invited.', { name: ltr(donor.fullName) }))}
                    aria-label={t('Invite {name}', { name: donor.fullName })}
                  >
                    {t('Invite')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-sm text-slate-600">
            {t('Only donors who joined the regular donor programme themselves, whose blood is safe for this patient, who live in or near {city}, and who are not promised to another patient.', { city: ltr(plan.hospitalCity) })}
          </p>
        </>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ The page

export function CarePlanDetail() {
  const { id } = useParams();
  const location = useLocation();
  const { data: plan, error, put } = useLoad<Plan>(`/care-plans/${id}`);
  const [message, setMessage] = useState(
    (location.state as { justCreated?: boolean } | null)?.justCreated ? t('The patient is registered. The blood bank can now invite regular donors.') : '',
  );
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState('');

  if (error) {
    return (
      <>
        <Alert>{error}</Alert>
        <p className="mt-4">
          <Link to="/thalassaemia" className="font-medium text-blue-800 underline">
            {t('Back to thalassaemia care plans')}
          </Link>
        </p>
      </>
    );
  }
  if (!plan) return <p className="text-slate-600">{t('Loading…')}</p>;

  const act: Act = async (key, path, body, done, method = 'POST') => {
    setActionError('');
    setBusy(key);
    try {
      put(await api<Plan>(path, { method, body }));
      setMessage(done);
      return true;
    } catch (e) {
      setActionError(errorMessage(e));
      return false;
    } finally {
      setBusy('');
    }
  };

  const named = plan.members !== null;
  const mine = plan.can.edit || plan.can.resume;
  const facts: [string, ReactNode][] = [
    [t("Patient's hospital number"), <bdi dir="ltr" className="tabular-nums">{plan.patientRef}</bdi>],
    [t('Hospital'), <bdi>{`${plan.hospital}, ${plan.hospitalCity}`}</bdi>],
    [t('Blood group'), <BloodBadge group={plan.bloodGroup} />],
    [t('Needs'), `${bags(plan.unitsPerVisit)} ${everyText(plan.intervalDays)}`],
    [t('Last transfusion'), plan.lastVisitOn ? formatDate(plan.lastVisitOn) : t('None recorded yet')],
    [t('Transfusions recorded'), plan.visitsDone],
    [t('Registered by'), <bdi>{plan.createdBy}</bdi>],
    ...(plan.notes ? ([[t('Notes'), <bdi className="block">{plan.notes}</bdi>]] as [string, ReactNode][]) : []),
  ];

  return (
    <>
      <p className="mb-2 text-sm">
        <Link to="/thalassaemia" className="font-medium text-blue-800 underline">
          <span aria-hidden="true" className="rtl:hidden">← </span>
          <span aria-hidden="true" className="ltr:hidden">→ </span>
          {t('Thalassaemia care plans')}
        </Link>
      </p>
      <PageTitle title={t('Care plan {number}', { number: ltr(plan.number) })} tabTitle={t('Care plan')}>
        <PlanChip status={plan.status} />
      </PageTitle>

      <div className="space-y-6">
        <div role="status">{message && <Alert kind="success">{message}</Alert>}</div>
        {actionError && <Alert>{actionError}</Alert>}
        {plan.overdue && (
          <Alert kind="info">
            {t('The transfusion planned for {date} has not been recorded.', { date: formatDate(plan.nextVisitOn) })}{' '}
            {mine ? t('Record it, or change the date of the next one.') : t('The hospital has not recorded it or moved the date yet.')}
          </Alert>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <Card title={t('The patient')}>
            <Facts rows={facts} />
          </Card>

          <Card title={t('Coming transfusions')}>
            {plan.status !== 'ACTIVE' ? (
              <p className="text-sm text-slate-700">
                {plan.status === 'PAUSED' ? t('The plan is paused, so nothing is planned.') : t('The plan has ended.')}
              </p>
            ) : (
              <>
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-start text-sm">
                    <thead className="bg-slate-100 text-slate-700">
                      <tr>
                        <th scope="col" className="px-4 py-2">{t('Date')}</th>
                        <th scope="col" className="px-4 py-2">{t('Blood')}</th>
                        <th scope="col" className="px-4 py-2">{named ? t('Whose turn, and when to give') : t('Regular donors')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {plan.schedule.map((visit, index) => (
                        <tr key={visit.date} className="border-t border-slate-200 align-top">
                          <td className="whitespace-nowrap px-4 py-2">
                            <span className={index === 0 ? 'font-semibold' : ''}>{formatDate(visit.date)}</span>
                            {index === 0 && <span className="block text-xs text-slate-600">{t('Next')}</span>}
                          </td>
                          <td className="px-4 py-2">
                            <VisitChip state={visit.state} />
                            {visit.missing > 0 && visit.state !== 'COVERED' && (
                              <span className="mt-1 block text-xs text-slate-600">
                                {visit.state === 'FROM_STOCK' ? t('{bags} from the shelf', { bags: bags(visit.missing) }) : t('{bags} without a donor', { bags: bags(visit.missing) })}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2">
                            {visit.turns === null ? (
                              visit.donors === 0 ? t('None ready') : t('{donors} ready', { donors: donors(visit.donors) })
                            ) : visit.turns.length === 0 ? (
                              <span className="text-slate-600">{t('Nobody free')}</span>
                            ) : (
                              <ul className="space-y-1">
                                {visit.turns.map((turn) => (
                                  <li key={turn.donorId}>
                                    <Link to={`/donors/${turn.donorId}`} className="font-medium text-blue-800 underline">
                                      <bdi>{turn.fullName}</bdi>
                                    </Link>
                                    <span className="block text-xs text-slate-600">
                                      {t('Gives {from} to {to}', { from: formatDate(turn.giveFrom), to: formatDate(turn.giveTo) })}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-3 text-sm text-slate-600">
                  {named
                    ? t('A donor gives 2 to 7 days before the transfusion, so the bag is tested and ready, then rests 12 weeks.')
                    : t('Regular donors: {n} of the {all} this schedule needs. Where no donor is ready, send a blood request as usual.', { n: plan.panel.active, all: plan.panel.needed })}
                </p>
              </>
            )}
          </Card>
        </div>

        {mine && <HospitalActions key={`${plan.status}-${plan.nextVisitOn}-${plan.intervalDays}-${plan.unitsPerVisit}`} plan={plan} act={act} busy={busy} />}
        {named && <Panel plan={plan} act={act} busy={busy} />}
        {plan.can.invite && <Suggested plan={plan} act={act} busy={busy} />}
      </div>
    </>
  );
}
