// Thalassaemia support. A patient with thalassaemia needs blood every few
// weeks for life, so one-off requests are not enough: each patient gets a
// small panel of regular donors who take turns.
//
//   Hospital and blood bank   see the list of patients on a care plan.
//   A donor                   sees the regular donor programme: join or
//                             leave, answer an invitation, see the next turn.
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarClock, HeartHandshake, Plus } from 'lucide-react';
import { api, errorMessage, type Page } from '../api';
import { useAuth } from '../auth';
import { PanelChip, PlanChip, VisitChip } from '../components/matching';
import { FilterLinks, Pager } from '../components/supply';
import { Alert, BloodBadge, Button, ButtonLink, Card, PageTitle } from '../components/ui';
import { bags, formatDate } from '../lib/format';
import { useLoad } from '../lib/hooks';
import {
  canRegisterPatients, everyText, isDonorAccount, type CarePlanSummary, type OwnMembership, type OwnProgramme,
} from '../lib/matching';

// ------------------------------------------------------------- For the donor

function Membership({ item, onChanged }: { item: OwnMembership; onChanged: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [leaving, setLeaving] = useState(false);

  async function send(path: string, body: object | undefined, done: string) {
    setError('');
    setBusy(true);
    try {
      await api(path, { method: 'POST', body });
      onChanged(done);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  const invited = item.status === 'INVITED';
  return (
    <li className={`rounded-xl border bg-white p-5 ${invited ? 'border-l-4 border-blue-300 border-l-blue-700' : 'border-slate-200'}`}>
      <div className="flex flex-wrap items-center gap-3">
        <BloodBadge group={item.patientGroup} />
        <h3 className="flex-1 font-semibold">
          {invited ? 'A patient needs a regular donor like you' : 'Your patient'} <span className="font-normal text-slate-600">· {item.hospital}, {item.city}</span>
        </h3>
        <PanelChip status={item.status} />
      </div>
      <p className="mt-3 text-sm text-slate-700">
        This patient has thalassaemia and needs {item.patientGroup} blood {everyText(item.intervalDays)}. A few donors take turns, so each of
        you gives about every three months.
      </p>

      {invited ? (
        <div className="mt-4 flex flex-wrap gap-3">
          <Button disabled={busy} onClick={() => send(`/care-plans/mine/${item.id}/respond`, { accept: true }, 'Thank you. You are on the panel. Your first turn is shown below.')}>
            Yes, I will be a regular donor
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => send(`/care-plans/mine/${item.id}/respond`, { accept: false }, 'You said no to this invitation. Nothing else changes.')}>
            No, not this time
          </Button>
        </div>
      ) : (
        <>
          <div className="mt-4 flex items-start gap-3 rounded-lg bg-slate-50 p-4 text-sm">
            <CalendarClock className="mt-0.5 h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
            {item.paused ? (
              <p>The hospital has paused the transfusions for now. You have no turn until they start again.</p>
            ) : item.nextTurn ? (
              <p>
                <strong>
                  Your next turn: give blood between {formatDate(item.nextTurn.giveFrom)} and {formatDate(item.nextTurn.giveTo)}.
                </strong>{' '}
                The transfusion is on {formatDate(item.nextTurn.transfusionOn)}, and blood is tested before it is used.
              </p>
            ) : (
              <p>No turn for you in the coming months. Another donor on the panel is next, or you are still resting after your last donation.</p>
            )}
          </div>
          <div className="mt-3">
            {leaving ? (
              <span className="flex flex-wrap items-center gap-2">
                <Button disabled={busy} onClick={() => send(`/care-plans/mine/${item.id}/leave`, undefined, 'You stepped down from the panel. The blood bank will look for another donor.')}>
                  Yes, step down
                </Button>
                <Button variant="secondary" onClick={() => setLeaving(false)}>
                  Stay on the panel
                </Button>
              </span>
            ) : (
              <button type="button" className="min-h-11 text-sm font-medium text-blue-800 underline" onClick={() => setLeaving(true)}>
                Step down from this panel
              </button>
            )}
          </div>
        </>
      )}
      {error && (
        <div className="mt-3">
          <Alert>{error}</Alert>
        </div>
      )}
    </li>
  );
}

function RegularDonor() {
  const { data, error, reload } = useLoad<OwnProgramme>('/care-plans/mine');
  const [message, setMessage] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);

  if (error) return <Alert>{error}</Alert>;
  if (!data) return <p className="text-slate-600">Loading…</p>;

  async function setProgramme(regularDonor: boolean) {
    setActionError('');
    setBusy(true);
    try {
      await api('/care-plans/programme', { method: 'PUT', body: { regularDonor } });
      setMessage(
        regularDonor
          ? 'You have joined the regular donor programme. The blood bank will invite you when a patient near you needs your blood group.'
          : 'You have left the regular donor programme.',
      );
      setLeaving(false);
      reload();
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const weeks = Math.round(data.rules.daysBetweenDonations / 7);
  return (
    <>
      <PageTitle title="Regular donor" />
      <p className="-mt-3 mb-6 max-w-2xl text-slate-700">
        Children and adults with thalassaemia need blood every few weeks, for life. Regular donors are matched with one patient and take
        turns, so that patient never has to search for blood.
      </p>

      <div role="status" className="mb-4">
        {message && <Alert kind="success">{message}</Alert>}
      </div>
      {actionError && (
        <div className="mb-4">
          <Alert>{actionError}</Alert>
        </div>
      )}

      {!data.hasDonorRecord ? (
        <Alert kind="info">This account has no donor record yet, so it cannot join the programme. Ask the blood bank at your next visit.</Alert>
      ) : !data.regularDonor ? (
        <Card className="max-w-2xl">
          <div className="flex items-start gap-4">
            <HeartHandshake className="mt-1 h-8 w-8 shrink-0 text-brand-700" aria-hidden="true" />
            <div>
              <h2 className="text-lg font-semibold">Become a regular donor</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
                <li>You give blood about every {weeks} weeks, three or four times a year.</li>
                <li>The blood bank matches you with one patient near you. You are asked first, and you can say no.</li>
                <li>You never learn who the patient is, and the patient's hospital never learns who you are.</li>
                <li>You can leave at any time.</li>
              </ul>
              <Button className="mt-4" disabled={busy} onClick={() => setProgramme(true)}>
                {busy ? 'Joining…' : 'Join the regular donor programme'}
              </Button>
            </div>
          </div>
        </Card>
      ) : (
        <div className="max-w-3xl space-y-6">
          <section aria-labelledby="matches-title">
            <h2 id="matches-title" className="mb-3 text-lg font-semibold">
              Your match
            </h2>
            {data.memberships.length === 0 ? (
              <p className="rounded-xl border border-slate-200 bg-white p-5 text-slate-700">
                You are in the programme. No patient is matched with you yet. When one near you needs {data.bloodGroup ?? 'your'} blood, the
                invitation shows here.
              </p>
            ) : (
              <ul className="space-y-4">
                {data.memberships.map((item) => (
                  <Membership
                    key={`${item.id}-${item.status}`}
                    item={item}
                    onChanged={(text) => {
                      setMessage(text);
                      reload();
                    }}
                  />
                ))}
              </ul>
            )}
          </section>

          <p className="text-sm text-slate-700">
            You joined the regular donor programme.{' '}
            {leaving ? (
              <span className="mt-2 flex flex-wrap items-center gap-2">
                <span>Leaving also gives up your place on a panel.</span>
                <Button disabled={busy} onClick={() => setProgramme(false)}>
                  Yes, leave the programme
                </Button>
                <Button variant="secondary" onClick={() => setLeaving(false)}>
                  Stay
                </Button>
              </span>
            ) : (
              <button type="button" className="min-h-11 font-medium text-blue-800 underline" onClick={() => setLeaving(true)}>
                Leave the programme
              </button>
            )}
          </p>
        </div>
      )}
    </>
  );
}

// --------------------------------------------- For the hospital and the bank

type View = 'active' | 'all';

function PlanList() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const view: View = params.get('view') === 'all' ? 'all' : 'active';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const list = useLoad<Page<CarePlanSummary> & { view: View }>(`/care-plans?view=${view}&page=${page}`);
  if (!user) return null;
  const hospital = canRegisterPatients(user.role);

  return (
    <>
      <PageTitle title="Thalassaemia care plans">
        {hospital && (
          <ButtonLink to="/thalassaemia/new">
            <Plus className="h-4 w-4" aria-hidden="true" />
            Register a patient
          </ButtonLink>
        )}
      </PageTitle>
      <p className="-mt-3 mb-5 max-w-3xl text-slate-700">
        {hospital
          ? 'Patients who need blood every few weeks. The blood bank keeps a small panel of regular donors ready for each one.'
          : 'Patients who need blood every few weeks, and the panel of regular donors behind each one.'}
      </p>

      <FilterLinks
        label="Which plans to show"
        options={[
          { value: 'active', label: 'Running and paused' },
          { value: 'all', label: 'All, with ended' },
        ]}
        current={view}
        onChange={(value) => setParams(value === 'active' ? {} : { view: value })}
      />

      <div className="mt-4">
        {list.error && <Alert>{list.error}</Alert>}
        {list.data && (
          <>
            <p className="mb-2 text-sm text-slate-700" role="status">
              {list.data.total} {list.data.total === 1 ? 'patient' : 'patients'}.
            </p>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th scope="col" className="px-4 py-3">Plan</th>
                    <th scope="col" className="px-4 py-3">Patient</th>
                    <th scope="col" className="px-4 py-3">Blood</th>
                    <th scope="col" className="px-4 py-3">Next transfusion</th>
                    <th scope="col" className="px-4 py-3">Regular donors</th>
                    <th scope="col" className="px-4 py-3">State</th>
                  </tr>
                </thead>
                <tbody>
                  {list.data.items.map((plan) => (
                    <tr key={plan.id} className="border-t border-slate-200 align-top">
                      <td className="px-4 py-3">
                        <Link to={`/thalassaemia/${plan.id}`} className="whitespace-nowrap font-medium tabular-nums text-blue-800 underline">
                          {plan.number}
                        </Link>
                      </td>
                      <td className="px-4 py-3">
                        <span className="whitespace-nowrap tabular-nums">{plan.patientRef}</span>
                        {!hospital && <span className="block text-xs text-slate-600">{plan.hospital}</span>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <BloodBadge group={plan.bloodGroup} />
                        <span className="mt-1 block text-xs text-slate-600">
                          {bags(plan.unitsPerVisit)}, {everyText(plan.intervalDays)}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {plan.status === 'ENDED' ? (
                          '–'
                        ) : (
                          <>
                            <span className={`whitespace-nowrap ${plan.overdue ? 'font-semibold text-red-800' : ''}`}>{formatDate(plan.nextVisitOn)}</span>
                            {plan.overdue && <span className="block text-xs font-semibold text-red-800">Date has passed</span>}
                            {plan.nextVisitState && (
                              <span className="mt-1 block">
                                <VisitChip state={plan.nextVisitState} />
                              </span>
                            )}
                          </>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {plan.status === 'ENDED' ? (
                          '–'
                        ) : (
                          <>
                            <span className="font-semibold tabular-nums">
                              {plan.panel.active} of {plan.panel.needed}
                            </span>
                            {plan.panel.invited > 0 && <span className="block text-xs text-slate-600">{plan.panel.invited} invited, no answer yet</span>}
                            {plan.panel.short > 0 && plan.status === 'ACTIVE' && (
                              <span className="block text-xs font-semibold text-red-800">{plan.panel.short} more needed</span>
                            )}
                          </>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <PlanChip status={plan.status} />
                      </td>
                    </tr>
                  ))}
                  {list.data.items.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-600">
                        {hospital ? 'No patients yet. Register a patient who needs blood regularly.' : 'No hospital has registered a patient yet.'}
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
              onChange={(next) => setParams({ ...(view === 'active' ? {} : { view }), page: String(next) })}
            />
          </>
        )}
      </div>
    </>
  );
}

export function CarePlans() {
  const { user } = useAuth();
  if (!user) return null;
  return isDonorAccount(user.role) ? <RegularDonor /> : <PlanList />;
}
