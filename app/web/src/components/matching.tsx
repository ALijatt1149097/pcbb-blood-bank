// Pieces shared by the alert, family circle and care plan screens, and the
// small parts those features add to screens that already existed: the menu
// entries, the note on a request's page, the numbers on the dashboard.
//
// As elsewhere, every label carries an icon and words as well as a colour.
import { msg, t, tc } from '../lib/i18n';
import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  Ban, BellRing, CircleAlert, CircleCheck, CircleX, Clock, Hourglass, Package, Pause, PhoneCall, UserCheck, UserX, type LucideIcon,
} from 'lucide-react';
import { api, type RequestDetail, type Role } from '../api';
import { useAuth } from '../auth';
import { useLoad } from '../lib/hooks';
import {
  canSeeAlerts, canSeeCarePlans, canSendAlerts, donors, isDonorAccount, PANEL_STATUS_LABELS, PLAN_STATUS_LABELS, VISIT_STATE_LABELS,
  type AlertCounts, type AlertResponse, type CarePlanCounts, type CarePlanStatus, type InboxCount, type PanelStatus, type RequestAlert,
  type VisitState,
} from '../lib/matching';
import { formatDateTime } from '../lib/format';
import { Chip } from './supply';
import { Alert, ButtonLink, Card, Figure, Figures } from './ui';

// -------------------------------------------------------------------- Labels

export function AlertStateChip({ open, endedBecause }: { open: boolean; endedBecause: string | null }) {
  return open ? (
    <Chip tone="red" icon={BellRing}>
      {t('Asking donors')}
    </Chip>
  ) : (
    <Chip tone="grey" icon={Ban}>
      {t(endedBecause ?? 'Closed')}
    </Chip>
  );
}

const RESPONSE_LOOK: Record<AlertResponse, { label: string; tone: 'green' | 'grey' | 'amber'; icon: LucideIcon }> = {
  COMING: { label: msg('Coming'), tone: 'green', icon: CircleCheck },
  DECLINED: { label: msg('Cannot come'), tone: 'grey', icon: CircleX },
  NONE: { label: msg('No answer yet'), tone: 'amber', icon: Hourglass },
};

export function ResponseChip({ response }: { response: AlertResponse }) {
  const look = RESPONSE_LOOK[response];
  return (
    <Chip tone={look.tone} icon={look.icon}>
      {t(look.label)}
    </Chip>
  );
}

const PLAN_LOOK: Record<CarePlanStatus, { tone: 'green' | 'amber' | 'grey'; icon: LucideIcon }> = {
  ACTIVE: { tone: 'green', icon: CircleCheck },
  PAUSED: { tone: 'amber', icon: Pause },
  ENDED: { tone: 'grey', icon: Ban },
};

export function PlanChip({ status }: { status: CarePlanStatus }) {
  return (
    <Chip tone={PLAN_LOOK[status].tone} icon={PLAN_LOOK[status].icon}>
      {t(PLAN_STATUS_LABELS[status])}
    </Chip>
  );
}

const VISIT_LOOK: Record<VisitState, { tone: 'green' | 'red' | 'blue'; icon: LucideIcon }> = {
  COVERED: { tone: 'green', icon: UserCheck },
  SHORT: { tone: 'red', icon: CircleAlert },
  FROM_STOCK: { tone: 'blue', icon: Package },
};

export function VisitChip({ state }: { state: VisitState }) {
  return (
    <Chip tone={VISIT_LOOK[state].tone} icon={VISIT_LOOK[state].icon}>
      {t(VISIT_STATE_LABELS[state])}
    </Chip>
  );
}

const PANEL_LOOK: Record<PanelStatus, { tone: 'green' | 'amber' | 'grey'; icon: LucideIcon }> = {
  ACTIVE: { tone: 'green', icon: UserCheck },
  INVITED: { tone: 'amber', icon: Clock },
  DECLINED: { tone: 'grey', icon: UserX },
  LEFT: { tone: 'grey', icon: UserX },
  REMOVED: { tone: 'grey', icon: Ban },
};

export function PanelChip({ status }: { status: PanelStatus }) {
  return (
    <Chip tone={PANEL_LOOK[status].tone} icon={PANEL_LOOK[status].icon}>
      {t(PANEL_STATUS_LABELS[status])}
    </Chip>
  );
}

/** "Typed in by staff", next to an answer that the donor did not enter themselves. */
export function ByStaffNote() {
  return (
    <span className="mt-1 flex items-center gap-1 text-xs text-slate-600">
      <PhoneCall className="h-3 w-3" aria-hidden="true" />
      {t('By phone, typed in by staff')}
    </span>
  );
}

/** "3 coming, 2 cannot, 9 no answer yet" in one line. */
export function answersText(counts: AlertCounts): string {
  return t('{coming} coming, {declined} cannot, {waiting} no answer yet', { coming: counts.coming, declined: counts.declined, waiting: counts.waiting });
}

// ---------------------------------------------------------------------- Menu

/**
 * How many things are waiting for a donor's answer. Asked again whenever the
 * person moves to another screen, so the number in the menu follows what
 * they have just answered.
 */
export function useInbox(role: Role | undefined): InboxCount {
  const { pathname } = useLocation();
  const [count, setCount] = useState<InboxCount>({ alerts: 0, invitations: 0 });
  const wanted = role !== undefined && isDonorAccount(role);
  useEffect(() => {
    if (!wanted) return;
    let current = true;
    api<InboxCount>('/alerts/mine/count')
      .then((answer) => current && setCount(answer))
      // The menu works without the number, so a failure here shows nothing.
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [wanted, pathname]);
  return count;
}

function Waiting({ count, what }: { count: number; what: string }) {
  if (count === 0) return null;
  return (
    <span className="ms-1.5 rounded-full bg-red-700 px-1.5 py-0.5 text-xs font-bold tabular-nums text-white">
      {count}
      <span className="sr-only"> {what}</span>
    </span>
  );
}

/** The menu entries for alerts, the family circle and thalassaemia, for whoever may open them. */
export function MatchingLinks({
  role,
  inbox,
  className,
}: {
  role: Role;
  /** The numbers from useInbox. The frame loads them once and shows them here and on the phone's Menu button. */
  inbox: InboxCount;
  className: (state: { isActive: boolean }) => string;
}) {
  const donor = isDonorAccount(role);
  return (
    <>
      {(donor || canSeeAlerts(role)) && (
        <NavLink to="/alerts" className={className}>
          {tc('Alerts')}
          {donor && <Waiting count={inbox.alerts} what={tc('waiting for your answer')} />}
        </NavLink>
      )}
      {donor && (
        <NavLink to="/family" className={className}>
          {tc('Family circle')}
        </NavLink>
      )}
      {(donor || canSeeCarePlans(role)) && (
        <NavLink to="/thalassaemia" className={className}>
          {donor ? tc('Regular donor') : tc('Thalassaemia')}
          {donor && <Waiting count={inbox.invitations} what={tc('invitation waiting for your answer')} />}
        </NavLink>
      )}
    </>
  );
}

// ------------------------------------------------- On a hospital request's page

/**
 * What a request's page says about the donors alerted for it. The blood
 * bank can send an alert from here and open the ones that were sent. A
 * hospital sees the numbers only.
 */
export function RequestAlerts({ request }: { request: RequestDetail }) {
  const { user } = useAuth();
  const { data } = useLoad<{ alerts: RequestAlert[] }>(`/alerts/request/${request.id}`);
  if (!user || !data) return null;
  const maySend = canSendAlerts(user.role) && request.status === 'PENDING' && request.urgency !== 'ROUTINE' && !data.alerts.some((alert) => alert.open);
  if (data.alerts.length === 0 && !maySend) return null;

  return (
    <Card title={t('Donors alerted')}>
      {data.alerts.length === 0 ? (
        <p className="text-sm text-slate-700">{t('No donors have been alerted for this request.')}</p>
      ) : (
        <ul className="space-y-3 text-sm">
          {data.alerts.map((alert) => (
            <li key={alert.number}>
              <div className="flex flex-wrap items-center gap-2">
                {alert.id ? (
                  <Link to={`/alerts/${alert.id}`} className="font-medium tabular-nums text-blue-800 underline">
                    {alert.number}
                  </Link>
                ) : (
                  <span className="font-medium tabular-nums">{alert.number}</span>
                )}
                <AlertStateChip open={alert.open} endedBecause={alert.endedBecause} />
              </div>
              <p className="mt-1 text-slate-700">
                {alert.automatic
                  ? t('{donors} asked on {when}, automatically.', { donors: donors(alert.counts.alerted), when: formatDateTime(alert.sentAt) })
                  : t('{donors} asked on {when}.', { donors: donors(alert.counts.alerted), when: formatDateTime(alert.sentAt) })}{' '}
                {answersText(alert.counts)}
                {alert.counts.donated > 0 ? t(', {n} gave blood since', { n: alert.counts.donated }) : ''}
                {t('.')}
              </p>
            </li>
          ))}
        </ul>
      )}
      {maySend && (
        <div className="mt-4">
          <p className="mb-3 text-sm text-slate-700">{t('Ask donors nearby whose blood is safe for this patient to come in.')}</p>
          <ButtonLink to={`/alerts/new?request=${request.id}`} variant="secondary">
            <BellRing className="h-4 w-4" aria-hidden="true" />
            {t('Alert donors')}
          </ButtonLink>
        </div>
      )}
      {!canSendAlerts(user.role) && data.alerts.length > 0 && (
        <p className="mt-3 text-sm text-slate-600">{t('Donors give at the blood bank, and their blood is tested before it is sent to you.')}</p>
      )}
    </Card>
  );
}

// -------------------------------------------------------------- On the dashboard

/** For a donor: what is waiting for their answer, at the top of their first screen. */
export function DonorInboxNote() {
  const { user } = useAuth();
  const inbox = useInbox(user?.role);
  // Each is one line of the "waiting for you" panel on the donor's first screen.
  const row = 'flex flex-wrap items-center justify-between gap-3 px-5 py-4';
  return (
    <>
      {inbox.alerts > 0 && (
        <div role="alert" className={row}>
          <p className="font-medium text-brand-900">{t('Blood of a group you can give is needed near you.')}</p>
          <ButtonLink to="/alerts">{inbox.alerts === 1 ? t('See the alert and answer') : t('See the {n} alerts and answer', { n: inbox.alerts })}</ButtonLink>
        </div>
      )}
      {inbox.invitations > 0 && (
        <div role="status" className={row}>
          <p className="font-medium text-slate-800">{t('You have been matched with a patient who needs blood regularly.')}</p>
          <ButtonLink to="/thalassaemia" variant="secondary">
            {t('Read the invitation')}
          </ButtonLink>
        </div>
      )}
    </>
  );
}

/** For staff: open alerts and the thalassaemia patients who need attention. */
export function MatchingTiles({ role }: { role: Role }) {
  const alerts = useLoad<{ open: number }>(canSeeAlerts(role) ? '/alerts?view=open&pageSize=1' : null);
  const plans = useLoad<CarePlanCounts>(canSeeCarePlans(role) ? '/care-plans/summary' : null);
  if (!alerts.data && !plans.data) return null;
  return (
    <section aria-labelledby="matching-title">
      <h2 id="matching-title" className="mb-3 font-display text-xl font-bold tracking-tight text-slate-950">
        {t('Donors and regular patients')}
      </h2>
      <Figures wide={4}>
        {alerts.data && <Figure to="/alerts" count={alerts.data.open} label={t('Alerts asking donors now')} />}
        {plans.data && (
          <>
            <Figure to="/thalassaemia" count={plans.data.active} label={t('Thalassaemia patients on a plan')} />
            <Figure to="/thalassaemia" count={plans.data.dueSoon} label={t('Transfusions due within 7 days')} />
            <Figure to="/thalassaemia" count={plans.data.shortOfDonors} label={t('Patients short of regular donors')} alert />
          </>
        )}
      </Figures>
    </section>
  );
}
