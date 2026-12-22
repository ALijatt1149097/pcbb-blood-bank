// Pieces shared by the appointment, donor card and reward screens.
import { Link } from 'react-router-dom';
import { Award, Ban, CalendarCheck, CalendarClock, CalendarX, CircleCheck, QrCode as QrIcon, UserCheck, type LucideIcon } from 'lucide-react';
import { VISIT_STATUS_LABELS, type MyVisits, type Rewards, type VisitStatus } from '../api';
import { useLoad } from '../lib/hooks';
import { t } from '../lib/i18n';
import { whenText } from '../lib/visits';
import { Chip } from './supply';

const VISIT_LOOK: Record<VisitStatus, { tone: 'green' | 'amber' | 'red' | 'blue' | 'grey'; icon: LucideIcon }> = {
  BOOKED: { tone: 'blue', icon: CalendarClock },
  ARRIVED: { tone: 'amber', icon: UserCheck },
  DONATED: { tone: 'green', icon: CircleCheck },
  DEFERRED: { tone: 'grey', icon: CalendarCheck },
  CANCELLED: { tone: 'grey', icon: Ban },
  MISSED: { tone: 'red', icon: CalendarX },
};

/** The state of a visit, as an icon and words as well as a colour. */
export function VisitChip({ status }: { status: VisitStatus }) {
  return (
    <Chip tone={VISIT_LOOK[status].tone} icon={VISIT_LOOK[status].icon}>
      {t(VISIT_STATUS_LABELS[status])}
    </Chip>
  );
}

/** What to do before giving blood. Shown wherever a visit is booked or looked at. */
export function BeforeYouCome() {
  return (
    <ul className="list-disc space-y-1 ps-5 text-sm text-slate-700">
      <li>{t('Bring your CNIC card.')}</li>
      <li>{t('Eat a meal and drink plenty of water before you come.')}</li>
      <li>{t('Sleep well the night before.')}</li>
      <li>{t('Feeling unwell on the day? Cancel or move the visit. It costs nothing.')}</li>
    </ul>
  );
}

/**
 * Three ways on from a donor's own record: their next visit, their card and
 * their level. Each part appears when its answer arrives. If one cannot be
 * loaded it is left out, because the record below does not depend on it.
 */
export function DonorShortcuts() {
  const visits = useLoad<MyVisits>('/appointments/mine');
  const rewards = useLoad<Rewards>('/rewards');
  const next = visits.data?.upcoming;
  // One panel with thin lines between the three, not a box around each. The focus ring is drawn inside, because the panel cuts off anything outside it.
  const tile = 'flex h-full items-center gap-3 bg-white px-5 py-4 hover:bg-slate-50 focus-visible:-outline-offset-2';
  const icon = 'h-6 w-6 shrink-0 text-brand-700';
  return (
    <nav aria-label={t('Your visits, card and rewards')}>
      <ul className="grid grid-cols-1 gap-px overflow-hidden rounded-2xl bg-slate-200 ring-1 ring-slate-200 sm:grid-cols-3">
        <li>
          <Link to={next || visits.data?.booking.allowed === false ? '/appointments' : '/appointments/new'} className={tile}>
            <CalendarClock className={icon} aria-hidden="true" />
            <span>
              <span className="block text-sm text-slate-600">{next ? t('Your next visit') : t('Appointments')}</span>
              <span className="block font-semibold">{next ? <bdi>{whenText(next)}</bdi> : visits.data?.booking.allowed === false ? t('See my appointments') : t('Book a visit')}</span>
            </span>
          </Link>
        </li>
        <li>
          <Link to="/card" className={tile}>
            <QrIcon className={icon} aria-hidden="true" />
            <span>
              <span className="block text-sm text-slate-600">{t('At the donation desk')}</span>
              <span className="block font-semibold">{t('Show my donor card')}</span>
            </span>
          </Link>
        </li>
        <li>
          <Link to="/rewards" className={tile}>
            <Award className={icon} aria-hidden="true" />
            <span>
              <span className="block text-sm text-slate-600">{rewards.data ? t('{n} points', { n: rewards.data.points }) : t('Levels and badges')}</span>
              <span className="block font-semibold">{rewards.data ? t(rewards.data.level.name) : t('My rewards')}</span>
            </span>
          </Link>
        </li>
      </ul>
    </nav>
  );
}
