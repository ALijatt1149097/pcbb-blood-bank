// Thalassaemia support. A patient with thalassaemia needs blood every few
// weeks for life, so one-off requests are not enough: each patient gets a
// small panel of regular donors who take turns.
//
//   Hospital and blood bank   see the list of patients on a care plan.
//   A donor                   sees the regular donor programme: join or
//                             leave, answer an invitation, see the next turn.
import { t } from '../lib/i18n';
import { ltr } from '../lib/compatibility';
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
    <li className={`rounded-xl border bg-white p-5 ${invited ? 'border-s-4 border-blue-300 border-s-blue-700' : 'border-slate-200'}`}>
      <div className="flex flex-wrap items-center gap-3">
        <BloodBadge group={item.patientGroup} />
        <h3 className="flex-1 font-semibold">
          {invited ? t('A patient needs a regular donor like you') : t('Your patient')} <span className="font-normal text-slate-600">· <bdi>{item.hospital}, {item.city}</bdi></span>
        </h3>
        <PanelChip status={item.status} />
      </div>
      <p className="mt-3 text-sm text-slate-700">
        {t('This patient has thalassaemia and needs {group} blood {every}. A few donors take turns, so each of you gives about every three months.', {
          group: ltr(item.patientGroup),
          every: everyText(item.intervalDays),
        })}
      </p>

      {invited ? (
        <div className="mt-4 flex flex-wrap gap-3">
          <Button disabled={busy} onClick={() => send(`/care-plans/mine/${item.id}/respond`, { accept: true }, t('Thank you. You are on the panel. Your first turn is shown below.'))}>
            {t('Yes, I will be a regular donor')}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => send(`/care-plans/mine/${item.id}/respond`, { accept: false }, t('You said no to this invitation. Nothing else changes.'))}>
            {t('No, not this time')}
          </Button>
        </div>
      ) : (
        <>
          <div className="mt-4 flex items-start gap-3 rounded-lg bg-slate-50 p-4 text-sm">
            <CalendarClock className="mt-0.5 h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
            {item.paused ? (
              <p>{t('The hospital has paused the transfusions for now. You have no turn until they start again.')}</p>
            ) : item.nextTurn ? (
              <p>
                <strong>
                  {t('Your next turn: give blood between {from} and {to}.', { from: formatDate(item.nextTurn.giveFrom), to: formatDate(item.nextTurn.giveTo) })}
                </strong>{' '}
                {t('The transfusion is on {date}, and blood is tested before it is used.', { date: formatDate(item.nextTurn.transfusionOn) })}
              </p>
            ) : (
              <p>{t('No turn for you in the coming months. Another donor on the panel is next, or you are still resting after your last donation.')}</p>
            )}
          </div>
          <div className="mt-3">
            {leaving ? (
              <span className="flex flex-wrap items-center gap-2">
                <Button disabled={busy} onClick={() => send(`/care-plans/mine/${item.id}/leave`, undefined, t('You stepped down from the panel. The blood bank will look for another donor.'))}>
                  {t('Yes, step down')}
                </Button>
                <Button variant="secondary" onClick={() => setLeaving(false)}>
                  {t('Stay on the panel')}
                </Button>
              </span>
            ) : (
              <button type="button" className="min-h-11 text-sm font-medium text-blue-800 underline" onClick={() => setLeaving(true)}>
                {t('Step down from this panel')}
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
  if (!data) return <p className="text-slate-600">{t('Loading…')}</p>;

  async function setProgramme(regularDonor: boolean) {
    setActionError('');
    setBusy(true);
    try {
      await api('/care-plans/programme', { method: 'PUT', body: { regularDonor } });
      setMessage(
        regularDonor
          ? t('You have joined the regular donor programme. The blood bank will invite you when a patient near you needs your blood group.')
          : t('You have left the regular donor programme.'),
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
      <PageTitle title={t('Regular donor')} />
      <p className="-mt-3 mb-6 max-w-2xl text-slate-700">
        {t('Children and adults with thalassaemia need blood every few weeks, for life. Regular donors are matched with one patient and take turns, so that patient never has to search for blood.')}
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
        <Alert kind="info">{t('This account has no donor record yet, so it cannot join the programme. Ask the blood bank at your next visit.')}</Alert>
      ) : !data.regularDonor ? (
        <Card className="max-w-2xl">
          <div className="flex items-start gap-4">
            <HeartHandshake className="mt-1 h-8 w-8 shrink-0 text-brand-700" aria-hidden="true" />
            <div>
              <h2 className="text-lg font-semibold">{t('Become a regular donor')}</h2>
              <ul className="mt-2 list-disc space-y-1 ps-5 text-sm text-slate-700">
                <li>{t('You give blood about every {n} weeks, three or four times a year.', { n: weeks })}</li>
                <li>{t('The blood bank matches you with one patient near you. You are asked first, and you can say no.')}</li>
                <li>{t('You never learn who the patient is, and the patient\'s hospital never learns who you are.')}</li>
                <li>{t('You can leave at any time.')}</li>
              </ul>
              <Button className="mt-4" disabled={busy} onClick={() => setProgramme(true)}>
                {busy ? t('Joining…') : t('Join the regular donor programme')}
              </Button>
            </div>
          </div>
        </Card>
      ) : (
        <div className="max-w-3xl space-y-6">
          <section aria-labelledby="matches-title">
            <h2 id="matches-title" className="mb-3 text-lg font-semibold">
              {t('Your match')}
            </h2>
            {data.memberships.length === 0 ? (
              <p className="rounded-xl border border-slate-200 bg-white p-5 text-slate-700">
                {data.bloodGroup
                  ? t('You are in the programme. No patient is matched with you yet. When one near you needs {group} blood, the invitation shows here.', { group: ltr(data.bloodGroup) })
                  : t('You are in the programme. No patient is matched with you yet. When one near you needs your blood, the invitation shows here.')}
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
            {t('You joined the regular donor programme.')}{' '}
            {leaving ? (
              <span className="mt-2 flex flex-wrap items-center gap-2">
                <span>{t('Leaving also gives up your place on a panel.')}</span>
                <Button disabled={busy} onClick={() => setProgramme(false)}>
                  {t('Yes, leave the programme')}
                </Button>
                <Button variant="secondary" onClick={() => setLeaving(false)}>
                  {t('Stay')}
                </Button>
              </span>
            ) : (
              <button type="button" className="min-h-11 font-medium text-blue-800 underline" onClick={() => setLeaving(true)}>
                {t('Leave the programme')}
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
      <PageTitle title={t('Thalassaemia care plans')}>
        {hospital && (
          <ButtonLink to="/thalassaemia/new">
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t('Register a patient')}
          </ButtonLink>
        )}
      </PageTitle>
      <p className="-mt-3 mb-5 max-w-3xl text-slate-700">
        {hospital
          ? t('Patients who need blood every few weeks. The blood bank keeps a small panel of regular donors ready for each one.')
          : t('Patients who need blood every few weeks, and the panel of regular donors behind each one.')}
      </p>

      <FilterLinks
        label={t('Which plans to show')}
        options={[
          { value: 'active', label: t('Running and paused') },
          { value: 'all', label: t('All, with ended') },
        ]}
        current={view}
        onChange={(value) => setParams(value === 'active' ? {} : { view: value })}
      />

      <div className="mt-4">
        {list.error && <Alert>{list.error}</Alert>}
        {list.data && (
          <>
            <p className="mb-2 text-sm text-slate-700" role="status">
              {list.data.total === 1 ? t('1 patient.') : t('{n} patients.', { n: list.data.total })}
            </p>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-start text-sm">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th scope="col" className="px-4 py-3">{t('Plan')}</th>
                    <th scope="col" className="px-4 py-3">{t('Patient')}</th>
                    <th scope="col" className="px-4 py-3">{t('Blood')}</th>
                    <th scope="col" className="px-4 py-3">{t('Next transfusion')}</th>
                    <th scope="col" className="px-4 py-3">{t('Regular donors')}</th>
                    <th scope="col" className="px-4 py-3">{t('State')}</th>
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
                            {plan.overdue && <span className="block text-xs font-semibold text-red-800">{t('Date has passed')}</span>}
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
                              {t('{n} of {limit}', { n: plan.panel.active, limit: plan.panel.needed })}
                            </span>
                            {plan.panel.invited > 0 && <span className="block text-xs text-slate-600">{t('{n} invited, no answer yet', { n: plan.panel.invited })}</span>}
                            {plan.panel.short > 0 && plan.status === 'ACTIVE' && (
                              <span className="block text-xs font-semibold text-red-800">{t('{n} more needed', { n: plan.panel.short })}</span>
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
                        {hospital ? t('No patients yet. Register a patient who needs blood regularly.') : t('No hospital has registered a patient yet.')}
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
