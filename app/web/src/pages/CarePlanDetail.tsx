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
    if (await act('visit', `/care-plans/${plan.id}/visit`, { givenOn }, `Transfusion on ${formatDate(givenOn)} recorded. The next one is planned.`)) setOpen('');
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
    if (await act('edit', `/care-plans/${plan.id}`, scheduleBody(form), 'The schedule was changed.', 'PUT')) setOpen('');
  }

  const setStatus = (status: 'ACTIVE' | 'PAUSED' | 'ENDED', done: string) =>
    act('status', `/care-plans/${plan.id}/status`, { status }, done).then((ok) => ok && setOpen(''));

  return (
    <Card title="For your ward">
      {open === '' && (
        <div className="flex flex-wrap gap-3">
          {plan.can.recordVisit && <Button onClick={() => setOpen('visit')}>Record a transfusion</Button>}
          {plan.can.recordVisit && (
            <ButtonLink to={`/requests/new?patient=${encodeURIComponent(plan.patientRef)}&group=${encodeURIComponent(plan.bloodGroup)}&bags=${plan.unitsPerVisit}&reason=THALASSAEMIA`} variant="secondary">
              Request blood for this patient
            </ButtonLink>
          )}
          {plan.can.edit && (
            <Button variant="secondary" onClick={() => setOpen('edit')}>
              Change the schedule
            </Button>
          )}
          {plan.can.pause && (
            <Button variant="secondary" disabled={busy === 'status'} onClick={() => setStatus('PAUSED', 'The plan is paused. Donors have no turns until it starts again.')}>
              Pause
            </Button>
          )}
          {plan.can.resume && (
            <Button disabled={busy === 'status'} onClick={() => setStatus('ACTIVE', 'The plan is running again.')}>
              {plan.status === 'ENDED' ? 'Start the plan again' : 'Resume'}
            </Button>
          )}
          {plan.can.end && (
            <Button variant="secondary" onClick={() => setOpen('end')}>
              End the plan
            </Button>
          )}
        </div>
      )}

      {open === 'visit' && (
        <form onSubmit={recordVisit} className="max-w-sm space-y-4" noValidate>
          <Field
            id="givenOn"
            label="Date of the transfusion"
            hint={`The next one is then planned ${plan.intervalDays} days later.`}
            type="date"
            max={today()}
            value={givenOn}
            onChange={(e) => setGivenOn(e.target.value)}
          />
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={busy === 'visit' || !givenOn}>
              {busy === 'visit' ? 'Saving…' : 'Record transfusion'}
            </Button>
            <Button type="button" variant="secondary" onClick={() => setOpen('')}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      {open === 'edit' && (
        <form onSubmit={saveSchedule} className="max-w-xl space-y-4" noValidate>
          <ScheduleFields form={form} problems={problems} onChange={setForm} />
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={busy === 'edit'}>
              {busy === 'edit' ? 'Saving…' : 'Save the schedule'}
            </Button>
            <Button type="button" variant="secondary" onClick={() => setOpen('')}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      {open === 'end' && (
        <div className="space-y-3 text-sm">
          <p className="text-slate-800">
            Ending the plan sets its regular donors free to be matched with another patient. Do this when the patient no longer comes to
            this hospital. To stop for a while, pause it instead.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button disabled={busy === 'status'} onClick={() => setStatus('ENDED', 'The plan has ended. Its donors were set free.')}>
              Yes, end the plan
            </Button>
            <Button variant="secondary" onClick={() => setOpen('')}>
              Keep the plan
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
      status === 'ACTIVE' ? `Noted: ${member.fullName} said yes.` : status === 'DECLINED' ? `Noted: ${member.fullName} said no.` : `${member.fullName} was taken off the panel.`,
    );

  return (
    <Card title={`Regular donors for this patient (${plan.panel.active} of ${plan.panel.needed})`}>
      {members.length === 0 ? (
        <p className="text-sm text-slate-700">Nobody has been invited yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-100 text-slate-700">
              <tr>
                <th scope="col" className="px-4 py-2">Donor</th>
                <th scope="col" className="px-4 py-2">Group</th>
                <th scope="col" className="px-4 py-2">Can give from</th>
                <th scope="col" className="px-4 py-2">Place on the panel</th>
                {plan.can.invite && <th scope="col" className="px-4 py-2">Record</th>}
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.id} className="border-t border-slate-200 align-top">
                  <td className="px-4 py-2">
                    <Link to={`/donors/${member.donorId}`} className="font-medium text-blue-800 underline">
                      {member.fullName}
                    </Link>
                    <span className="block text-xs text-slate-600">
                      {member.city} · {member.hasAccount ? 'Has an account' : 'No account: reach by phone'}
                    </span>
                  </td>
                  <td className="px-4 py-2">
                    <BloodBadge group={member.bloodGroup} />
                    {!member.sameGroup && <span className="mt-1 block text-xs text-slate-600">Safe for {plan.bloodGroup}</span>}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2">{member.nextEligibleOn && member.nextEligibleOn > today() ? formatDate(member.nextEligibleOn) : 'Now'}</td>
                  <td className="px-4 py-2">
                    <PanelChip status={member.status} />
                    {member.byStaff && member.respondedAt && <ByStaffNote />}
                  </td>
                  {plan.can.invite && (
                    <td className="px-4 py-2">
                      <div className="flex flex-wrap gap-2">
                        {member.status === 'INVITED' && (
                          <>
                            <Button variant="secondary" disabled={busy === member.id} onClick={() => record(member, 'ACTIVE')} aria-label={`${member.fullName} said yes`}>
                              Said yes
                            </Button>
                            <Button variant="secondary" disabled={busy === member.id} onClick={() => record(member, 'DECLINED')} aria-label={`${member.fullName} said no`}>
                              Said no
                            </Button>
                          </>
                        )}
                        {(member.status === 'INVITED' || member.status === 'ACTIVE') && (
                          <Button variant="secondary" disabled={busy === member.id} onClick={() => record(member, 'REMOVED')} aria-label={`Take ${member.fullName} off the panel`}>
                            Take off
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
        A donor rests 12 weeks between donations, so this schedule needs {donors(plan.panel.needed)}: enough for every transfusion, and one
        in reserve.
      </p>
    </Card>
  );
}

function Suggested({ plan, act, busy }: { plan: Plan; act: Act; busy: string }) {
  // Asked again after every change to the panel, so an invited donor leaves the list.
  const { data, error } = useLoad<Candidates>(`/care-plans/${plan.id}/candidates?panel=${plan.panel.active + plan.panel.invited}-${plan.members?.length ?? 0}`);
  return (
    <Card title="Donors to invite">
      {error && <Alert kind="info">{error}</Alert>}
      {data && (
        <>
          <p className="mb-3 text-sm text-slate-700" role="status">
            {data.stillNeeded === 0
              ? 'The panel is full, counting invitations without an answer yet.'
              : `${data.stillNeeded} more ${data.stillNeeded === 1 ? 'donor is' : 'donors are'} needed.`}{' '}
            {data.total === 0
              ? 'No regular donor nearby fits this patient right now.'
              : `${data.total} regular ${data.total === 1 ? 'donor fits' : 'donors fit'}, best match first.`}
          </p>
          {data.items.length > 0 && (
            <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
              {data.items.map((donor) => (
                <li key={donor.donorId} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 text-sm">
                  <BloodBadge group={donor.bloodGroup} />
                  <span className="min-w-40 flex-1">
                    <Link to={`/donors/${donor.donorId}`} className="font-medium text-blue-800 underline">
                      {donor.fullName}
                    </Link>
                    <span className="block text-xs text-slate-600">
                      {donor.city}
                      {donor.km > 0 ? `, ${donor.km} km away` : ''} · {donor.donations === 0 ? 'Has not given yet' : `Gave ${donor.donations} ${donor.donations === 1 ? 'time' : 'times'}`}
                      {donor.sameGroup ? '' : ` · Safe for ${plan.bloodGroup}`}
                      {donor.hasAccount ? '' : ' · No account'}
                    </span>
                  </span>
                  <span className="text-xs text-slate-600">
                    {donor.nextEligibleOn && donor.nextEligibleOn > today() ? `Can give from ${formatDate(donor.nextEligibleOn)}` : 'Can give now'}
                  </span>
                  <Button
                    variant="secondary"
                    disabled={busy === donor.donorId}
                    onClick={() => act(donor.donorId, `/care-plans/${plan.id}/panel`, { donorId: donor.donorId }, `${donor.fullName} was invited.`)}
                    aria-label={`Invite ${donor.fullName}`}
                  >
                    Invite
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-sm text-slate-600">
            Only donors who joined the regular donor programme themselves, whose blood is safe for this patient, who live in or near{' '}
            {plan.hospitalCity}, and who are not promised to another patient.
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
    (location.state as { justCreated?: boolean } | null)?.justCreated ? 'The patient is registered. The blood bank can now invite regular donors.' : '',
  );
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState('');

  if (error) {
    return (
      <>
        <Alert>{error}</Alert>
        <p className="mt-4">
          <Link to="/thalassaemia" className="font-medium text-blue-800 underline">
            Back to thalassaemia care plans
          </Link>
        </p>
      </>
    );
  }
  if (!plan) return <p className="text-slate-600">Loading…</p>;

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
    ["Patient's hospital number", <span className="tabular-nums">{plan.patientRef}</span>],
    ['Hospital', `${plan.hospital}, ${plan.hospitalCity}`],
    ['Blood group', <BloodBadge group={plan.bloodGroup} />],
    ['Needs', `${bags(plan.unitsPerVisit)} ${everyText(plan.intervalDays)}`],
    ['Last transfusion', plan.lastVisitOn ? formatDate(plan.lastVisitOn) : 'None recorded yet'],
    ['Transfusions recorded', plan.visitsDone],
    ['Registered by', plan.createdBy],
    ...(plan.notes ? ([['Notes', plan.notes]] as [string, ReactNode][]) : []),
  ];

  return (
    <>
      <p className="mb-2 text-sm">
        <Link to="/thalassaemia" className="font-medium text-blue-800 underline">
          ← Thalassaemia care plans
        </Link>
      </p>
      <PageTitle title={`Care plan ${plan.number}`} tabTitle="Care plan">
        <PlanChip status={plan.status} />
      </PageTitle>

      <div className="space-y-6">
        <div role="status">{message && <Alert kind="success">{message}</Alert>}</div>
        {actionError && <Alert>{actionError}</Alert>}
        {plan.overdue && (
          <Alert kind="info">
            The transfusion planned for {formatDate(plan.nextVisitOn)} has not been recorded.{' '}
            {mine ? 'Record it, or change the date of the next one.' : 'The hospital has not recorded it or moved the date yet.'}
          </Alert>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <Card title="The patient">
            <Facts rows={facts} />
          </Card>

          <Card title="Coming transfusions">
            {plan.status !== 'ACTIVE' ? (
              <p className="text-sm text-slate-700">
                {plan.status === 'PAUSED' ? 'The plan is paused, so nothing is planned.' : 'The plan has ended.'}
              </p>
            ) : (
              <>
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-100 text-slate-700">
                      <tr>
                        <th scope="col" className="px-4 py-2">Date</th>
                        <th scope="col" className="px-4 py-2">Blood</th>
                        <th scope="col" className="px-4 py-2">{named ? 'Whose turn, and when to give' : 'Regular donors'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {plan.schedule.map((visit, index) => (
                        <tr key={visit.date} className="border-t border-slate-200 align-top">
                          <td className="whitespace-nowrap px-4 py-2">
                            <span className={index === 0 ? 'font-semibold' : ''}>{formatDate(visit.date)}</span>
                            {index === 0 && <span className="block text-xs text-slate-600">Next</span>}
                          </td>
                          <td className="px-4 py-2">
                            <VisitChip state={visit.state} />
                            {visit.missing > 0 && visit.state !== 'COVERED' && (
                              <span className="mt-1 block text-xs text-slate-600">
                                {visit.state === 'FROM_STOCK' ? `${bags(visit.missing)} from the shelf` : `${bags(visit.missing)} without a donor`}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2">
                            {visit.turns === null ? (
                              visit.donors === 0 ? 'None ready' : `${donors(visit.donors)} ready`
                            ) : visit.turns.length === 0 ? (
                              <span className="text-slate-600">Nobody free</span>
                            ) : (
                              <ul className="space-y-1">
                                {visit.turns.map((turn) => (
                                  <li key={turn.donorId}>
                                    <Link to={`/donors/${turn.donorId}`} className="font-medium text-blue-800 underline">
                                      {turn.fullName}
                                    </Link>
                                    <span className="block text-xs text-slate-600">
                                      Gives {formatDate(turn.giveFrom)} to {formatDate(turn.giveTo)}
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
                    ? 'A donor gives 2 to 7 days before the transfusion, so the bag is tested and ready, then rests 12 weeks.'
                    : `Regular donors: ${plan.panel.active} of the ${plan.panel.needed} this schedule needs. Where no donor is ready, send a blood request as usual.`}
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
