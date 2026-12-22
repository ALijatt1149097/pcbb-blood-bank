// A donor's level, points and badges, and a certificate to print.
//
// This screen thanks people. It must never push anyone to give blood more
// often than is safe, so it has no countdown, no streak to lose, and no
// ranking against other donors. The numbers come from the donor's own
// donation records (see app/api/src/lib/rewards.ts).
import { rich, t } from '../lib/i18n';
import { Award, CalendarCheck, CalendarRange, Check, Droplet, Droplets, Gem, HeartHandshake, Lock, Printer, QrCode as QrIcon, Trophy, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Badge, Rewards as RewardsData } from '../api';
import { Alert, Button, Card, PageTitle } from '../components/ui';
import { FULL_NAME } from '../lib/brand';
import { formatDate, today } from '../lib/format';
import { useLoad } from '../lib/hooks';

const BADGE_ICONS: Record<string, LucideIcon> = {
  FIRST_DONATION: Droplet,
  THREE_DONATIONS: Droplets,
  FIVE_DONATIONS: HeartHandshake,
  TEN_DONATIONS: Trophy,
  KEPT_VISIT: CalendarCheck,
  CARD_CHECK_IN: QrIcon,
  YEAR_ROUND: CalendarRange,
  RARE_GROUP: Gem,
};

const times = (count: number): string => (count === 1 ? t('once') : count === 2 ? t('twice') : t('{n} times', { n: count }));

function BadgeTile({ badge }: { badge: Badge }) {
  const Icon = BADGE_ICONS[badge.id] ?? Award;
  return (
    <li className={`flex gap-3 px-5 py-4 ${badge.earned ? 'bg-white' : 'bg-slate-50'}`}>
      <span
        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full ${badge.earned ? 'bg-brand-700 text-white' : 'bg-slate-200 text-slate-600'}`}
        aria-hidden="true"
      >
        <Icon className="h-6 w-6" />
      </span>
      <div className="min-w-0">
        <h3 className="font-semibold">{t(badge.name)}</h3>
        <p className="text-sm text-slate-700">{t(badge.how)}</p>
        {/* Said in words and with an icon, not by colour alone. */}
        {badge.earned ? (
          <p className="mt-1 flex items-center gap-1 text-sm font-semibold text-green-800">
            <Check className="h-4 w-4" aria-hidden="true" />
            {badge.earnedOn ? t('Earned on {date}', { date: formatDate(badge.earnedOn) }) : t('Earned')}
          </p>
        ) : (
          <p className="mt-1 flex items-center gap-1 text-sm text-slate-700">
            <Lock className="h-4 w-4" aria-hidden="true" />
            {badge.need > 1 ? t('Not yet: {have} of {need}', { have: badge.have, need: badge.need }) : t('Not yet')}
          </p>
        )}
      </div>
    </li>
  );
}

/** A sheet to print and keep. Only shown once there is a donation to thank for. */
function Certificate({ data }: { data: RewardsData }) {
  return (
    <article
      className="print-sheet fixed-colours rounded-xl border-4 border-double border-brand-700 bg-white px-6 py-8 text-center"
      aria-label={t('Certificate of appreciation')}
    >
      <img src="/drop.svg" alt="" className="mx-auto h-12 w-12" />
      <p className="mt-2 text-sm font-semibold uppercase tracking-widest text-brand-700">{FULL_NAME}</p>
      <p className="mt-4 font-display text-3xl font-bold">{t('Certificate of appreciation')}</p>
      <p className="mt-4 text-slate-700">{t('presented to')}</p>
      <p className="mt-1 font-display text-3xl font-extrabold"><bdi>{data.holder.fullName}</bdi></p>
      <p className="mx-auto mt-4 max-w-xl text-slate-800">
        {rich(
          data.level.reachedOn
            ? 'for giving blood {times}, and reaching the level of {level} on {date}. Every donation is a bag of blood for a patient who needs it.'
            : 'for giving blood {times}, and reaching the level of {level}. Every donation is a bag of blood for a patient who needs it.',
          { times: times(data.donations), level: <strong>{t(data.level.name)}</strong>, date: data.level.reachedOn ? formatDate(data.level.reachedOn) : '' },
        )}
      </p>
      <p className="mt-6 text-sm text-slate-600">{t('Printed on {date}. Demo system: all records are made up.', { date: formatDate(today()) })}</p>
    </article>
  );
}

export function Rewards() {
  const rewards = useLoad<RewardsData>('/rewards');
  const data = rewards.data;
  if (rewards.error) return <Alert>{rewards.error}</Alert>;
  if (!data) return <p className="text-slate-600">{t('Loading your rewards…')}</p>;

  const next = data.next;
  const span = next ? next.points - data.level.points : 1;
  const done = next ? Math.round(((data.points - data.level.points) / span) * 100) : 100;
  const donationsToGo = next ? Math.ceil(next.pointsToGo / data.pointRules.donation) : 0;
  const earned = data.badges.filter((badge) => badge.earned).length;

  return (
    <>
      <PageTitle title={t('My rewards')} />
      <div className="space-y-8">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Card>
            <div className="flex flex-wrap items-center gap-4">
              <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-brand-700 text-white" aria-hidden="true">
                <Award className="h-9 w-9" />
              </span>
              <div>
                <p className="text-sm text-slate-600">{t('Your level')}</p>
                <h2 className="font-display text-3xl font-bold">{t(data.level.name)}</h2>
                <p className="text-slate-700">
                  {rich(data.donations === 1 ? '{points} points, {n} donation' : '{points} points, {n} donations', {
                    points: <strong className="tabular-nums">{data.points}</strong>,
                    n: <strong className="tabular-nums">{data.donations}</strong>,
                  })}
                </p>
              </div>
            </div>

            {next ? (
              <div className="mt-6">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-medium">{t(data.level.name)}</span>
                  <span className="font-medium">{t(next.name)}</span>
                </div>
                <div
                  className="mt-1 h-4 overflow-hidden rounded-full bg-slate-200"
                  role="progressbar"
                  aria-label={t('Progress towards {level}', { level: t(next.name) })}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={done}
                  aria-valuetext={t('{n} points to go', { n: next.pointsToGo })}
                >
                  <div className="h-full rounded-full bg-brand-700" style={{ width: `${Math.max(done, 3)}%` }} />
                </div>
                <p className="mt-2 text-slate-700">
                  {rich(donationsToGo === 1 ? '{points} points to {level}: about 1 more donation.' : '{points} points to {level}: about {n} more donations.', {
                    points: <strong className="tabular-nums">{next.pointsToGo}</strong>,
                    level: t(next.name),
                    n: donationsToGo,
                  })}
                </p>
              </div>
            ) : (
              <p className="mt-6 text-slate-700">{t('This is the highest level. Thank you for everything you have given.')}</p>
            )}
            <p className="mt-4 text-sm text-slate-600">
              {t('Points never run out, and there is nothing to lose by waiting. Give blood when the 12 weeks have passed and you feel well, not sooner.')}
            </p>
          </Card>

          <Card title={t('How points are earned')}>
            <ul className="space-y-2 text-slate-700">
              <li>
                {rich('{n} points for every donation.', { n: <strong className="tabular-nums">{data.pointRules.donation}</strong> })}
              </li>
              <li>
                {rich('{n} more when you booked the visit ahead and came on the day.', { n: <strong className="tabular-nums">{data.pointRules.keptVisit}</strong> })}{' '}
                <Link to="/appointments" className="font-medium text-blue-800 underline">
                  {t('Book a visit')}
                </Link>
              </li>
              <li>
                {rich('{a} for each friend you invited who gives blood, and {b} for your own first donation if a friend invited you.', {
                  a: <strong className="tabular-nums">{data.pointRules.invitedFriend}</strong>,
                  b: <strong className="tabular-nums">{data.pointRules.joinedByInvite}</strong>,
                })}{' '}
                <Link to="/community" className="font-medium text-blue-800 underline">
                  {t('Invite a friend')}
                </Link>
              </li>
            </ul>
            <h3 className="mt-5 text-sm font-semibold text-slate-800">{t('The levels')}</h3>
            <ol className="mt-2 space-y-1 text-sm">
              {data.levels.map((level) => {
                const reached = data.points >= level.points;
                return (
                  <li key={level.id} className={`flex items-center justify-between gap-3 ${level.id === data.level.id ? 'font-bold' : ''}`}>
                    <span className="flex items-center gap-2">
                      {reached ? <Check className="h-4 w-4 text-green-800" aria-hidden="true" /> : <span className="inline-block h-4 w-4" aria-hidden="true" />}
                      {t(level.name)}
                      <span className="sr-only">{' '}{level.id === data.level.id ? t('(your level)') : reached ? t('(reached)') : t('(not reached yet)')}</span>
                    </span>
                    <span className="tabular-nums text-slate-700">{t('{n} points', { n: level.points })}</span>
                  </li>
                );
              })}
            </ol>
          </Card>
        </div>

        <section aria-labelledby="badges">
          <h2 id="badges" className="mb-3 text-lg font-semibold">
            {t('Badges')}{' '}
            <span className="font-normal text-slate-600">{t('({earned} of {all} earned)', { earned, all: data.badges.length })}</span>
          </h2>
          {/* One panel with thin lines between the badges. The last cell stretches, so no grey gap is left at the end. */}
          <ul className="grid grid-cols-1 gap-px overflow-hidden rounded-2xl bg-slate-200 ring-1 ring-slate-200 sm:grid-cols-2 lg:grid-cols-3 [&>li:last-child]:col-span-full sm:[&>li:last-child:nth-child(even)]:col-span-1 lg:[&>li:last-child:nth-child(even)]:col-span-full lg:[&>li:last-child:nth-child(3n)]:col-span-1 lg:[&>li:last-child:nth-child(3n+2)]:col-span-2">
            {data.badges.map((badge) => (
              <BadgeTile key={badge.id} badge={badge} />
            ))}
          </ul>
        </section>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section aria-labelledby="statement">
            <h2 id="statement" className="mb-3 text-lg font-semibold">
              {t('Where your points came from')}
            </h2>
            {data.history.length === 0 ? (
              <p className="rounded-xl border border-slate-200 bg-white p-6 text-slate-700">{t('No points yet. Your first donation brings {n}.', { n: data.pointRules.donation })}</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-start text-sm">
                  <thead className="bg-slate-100 text-slate-700">
                    <tr>
                      <th scope="col" className="px-4 py-2">{t('Date')}</th>
                      <th scope="col" className="px-4 py-2">{t('For')}</th>
                      <th scope="col" className="px-4 py-2 text-end">{t('Points')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.history.map((line, index) => (
                      // Two lines can share a day (a donation and the visit kept for it), so the place in the list is the key.
                      <tr key={index} className="border-t border-slate-200">
                        <td className="whitespace-nowrap px-4 py-2 font-medium">{formatDate(line.on)}</td>
                        <td className="px-4 py-2">{t(line.why)}</td>
                        <td className="px-4 py-2 text-end tabular-nums" dir="ltr">+{line.points}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-300 font-bold">
                      <th scope="row" colSpan={2} className="px-4 py-2">
                        {t('Total')}
                      </th>
                      <td className="px-4 py-2 text-end tabular-nums">{data.points}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </section>

          <section aria-labelledby="certificate">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 id="certificate" className="text-lg font-semibold">
                {t('Your certificate')}
              </h2>
              {data.donations > 0 && (
                <Button type="button" variant="secondary" onClick={() => window.print()}>
                  <Printer className="h-4 w-4" aria-hidden="true" />
                  {t('Print the certificate')}
                </Button>
              )}
            </div>
            {data.donations > 0 ? (
              <Certificate data={data} />
            ) : (
              <p className="rounded-xl border border-slate-200 bg-white p-6 text-slate-700">{t('Your first certificate comes with your first donation.')}</p>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
