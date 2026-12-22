// A donor's level, points and badges, and a certificate to print.
//
// This screen thanks people. It must never push anyone to give blood more
// often than is safe, so it has no countdown, no streak to lose, and no
// ranking against other donors. The numbers come from the donor's own
// donation records (see app/api/src/lib/rewards.ts).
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

const times = (count: number): string => (count === 1 ? 'once' : count === 2 ? 'twice' : `${count} times`);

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
        <h3 className="font-semibold">{badge.name}</h3>
        <p className="text-sm text-slate-700">{badge.how}</p>
        {/* Said in words and with an icon, not by colour alone. */}
        {badge.earned ? (
          <p className="mt-1 flex items-center gap-1 text-sm font-semibold text-green-800">
            <Check className="h-4 w-4" aria-hidden="true" />
            Earned{badge.earnedOn ? ` on ${formatDate(badge.earnedOn)}` : ''}
          </p>
        ) : (
          <p className="mt-1 flex items-center gap-1 text-sm text-slate-700">
            <Lock className="h-4 w-4" aria-hidden="true" />
            Not yet{badge.need > 1 ? `: ${badge.have} of ${badge.need}` : ''}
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
      aria-label="Certificate of appreciation"
    >
      <img src="/drop.svg" alt="" className="mx-auto h-12 w-12" />
      <p className="mt-2 text-sm font-semibold uppercase tracking-widest text-brand-700">{FULL_NAME}</p>
      <p className="mt-4 font-display text-3xl font-bold">Certificate of appreciation</p>
      <p className="mt-4 text-slate-700">presented to</p>
      <p className="mt-1 font-display text-3xl font-extrabold">{data.holder.fullName}</p>
      <p className="mx-auto mt-4 max-w-xl text-slate-800">
        for giving blood {times(data.donations)}, and reaching the level of <strong>{data.level.name}</strong>
        {data.level.reachedOn ? ` on ${formatDate(data.level.reachedOn)}` : ''}. Every donation is a bag of blood for a patient who needs it.
      </p>
      <p className="mt-6 text-sm text-slate-600">Printed on {formatDate(today())}. Demo system: all records are made up.</p>
    </article>
  );
}

export function Rewards() {
  const rewards = useLoad<RewardsData>('/rewards');
  const data = rewards.data;
  if (rewards.error) return <Alert>{rewards.error}</Alert>;
  if (!data) return <p className="text-slate-600">Loading your rewards…</p>;

  const next = data.next;
  const span = next ? next.points - data.level.points : 1;
  const done = next ? Math.round(((data.points - data.level.points) / span) * 100) : 100;
  const donationsToGo = next ? Math.ceil(next.pointsToGo / data.pointRules.donation) : 0;
  const earned = data.badges.filter((badge) => badge.earned).length;

  return (
    <>
      <PageTitle title="My rewards" />
      <div className="space-y-8">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Card>
            <div className="flex flex-wrap items-center gap-4">
              <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-brand-700 text-white" aria-hidden="true">
                <Award className="h-9 w-9" />
              </span>
              <div>
                <p className="text-sm text-slate-600">Your level</p>
                <h2 className="font-display text-3xl font-bold">{data.level.name}</h2>
                <p className="text-slate-700">
                  <strong className="tabular-nums">{data.points}</strong> points, <strong className="tabular-nums">{data.donations}</strong>{' '}
                  {data.donations === 1 ? 'donation' : 'donations'}
                </p>
              </div>
            </div>

            {next ? (
              <div className="mt-6">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-medium">{data.level.name}</span>
                  <span className="font-medium">{next.name}</span>
                </div>
                <div
                  className="mt-1 h-4 overflow-hidden rounded-full bg-slate-200"
                  role="progressbar"
                  aria-label={`Progress towards ${next.name}`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={done}
                  aria-valuetext={`${next.pointsToGo} points to go`}
                >
                  <div className="h-full rounded-full bg-brand-700" style={{ width: `${Math.max(done, 3)}%` }} />
                </div>
                <p className="mt-2 text-slate-700">
                  <strong className="tabular-nums">{next.pointsToGo}</strong> points to {next.name}: about {donationsToGo} more {donationsToGo === 1 ? 'donation' : 'donations'}.
                </p>
              </div>
            ) : (
              <p className="mt-6 text-slate-700">This is the highest level. Thank you for everything you have given.</p>
            )}
            <p className="mt-4 text-sm text-slate-600">
              Points never run out, and there is nothing to lose by waiting. Give blood when the 12 weeks have passed and you feel well, not sooner.
            </p>
          </Card>

          <Card title="How points are earned">
            <ul className="space-y-2 text-slate-700">
              <li>
                <strong className="tabular-nums">{data.pointRules.donation}</strong> points for every donation.
              </li>
              <li>
                <strong className="tabular-nums">{data.pointRules.keptVisit}</strong> more when you booked the visit ahead and came on the day.{' '}
                <Link to="/appointments" className="font-medium text-blue-800 underline">
                  Book a visit
                </Link>
              </li>
              <li>
                <strong className="tabular-nums">{data.pointRules.invitedFriend}</strong> for each friend you invited who gives blood, and{' '}
                <strong className="tabular-nums">{data.pointRules.joinedByInvite}</strong> for your own first donation if a friend invited you.{' '}
                <Link to="/community" className="font-medium text-blue-800 underline">
                  Invite a friend
                </Link>
              </li>
            </ul>
            <h3 className="mt-5 text-sm font-semibold text-slate-800">The levels</h3>
            <ol className="mt-2 space-y-1 text-sm">
              {data.levels.map((level) => {
                const reached = data.points >= level.points;
                return (
                  <li key={level.id} className={`flex items-center justify-between gap-3 ${level.id === data.level.id ? 'font-bold' : ''}`}>
                    <span className="flex items-center gap-2">
                      {reached ? <Check className="h-4 w-4 text-green-800" aria-hidden="true" /> : <span className="inline-block h-4 w-4" aria-hidden="true" />}
                      {level.name}
                      <span className="sr-only">{level.id === data.level.id ? ' (your level)' : reached ? ' (reached)' : ' (not reached yet)'}</span>
                    </span>
                    <span className="tabular-nums text-slate-700">{level.points} points</span>
                  </li>
                );
              })}
            </ol>
          </Card>
        </div>

        <section aria-labelledby="badges">
          <h2 id="badges" className="mb-3 text-lg font-semibold">
            Badges{' '}
            <span className="font-normal text-slate-600">
              ({earned} of {data.badges.length} earned)
            </span>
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
              Where your points came from
            </h2>
            {data.history.length === 0 ? (
              <p className="rounded-xl border border-slate-200 bg-white p-6 text-slate-700">No points yet. Your first donation brings {data.pointRules.donation}.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-100 text-slate-700">
                    <tr>
                      <th scope="col" className="px-4 py-2">Date</th>
                      <th scope="col" className="px-4 py-2">For</th>
                      <th scope="col" className="px-4 py-2 text-right">Points</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.history.map((line, index) => (
                      // Two lines can share a day (a donation and the visit kept for it), so the place in the list is the key.
                      <tr key={index} className="border-t border-slate-200">
                        <td className="whitespace-nowrap px-4 py-2 font-medium">{formatDate(line.on)}</td>
                        <td className="px-4 py-2">{line.why}</td>
                        <td className="px-4 py-2 text-right tabular-nums">+{line.points}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-300 font-bold">
                      <th scope="row" colSpan={2} className="px-4 py-2">
                        Total
                      </th>
                      <td className="px-4 py-2 text-right tabular-nums">{data.points}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </section>

          <section aria-labelledby="certificate">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 id="certificate" className="text-lg font-semibold">
                Your certificate
              </h2>
              {data.donations > 0 && (
                <Button type="button" variant="secondary" onClick={() => window.print()}>
                  <Printer className="h-4 w-4" aria-hidden="true" />
                  Print the certificate
                </Button>
              )}
            </div>
            {data.donations > 0 ? (
              <Certificate data={data} />
            ) : (
              <p className="rounded-xl border border-slate-200 bg-white p-6 text-slate-700">Your first certificate comes with your first donation.</p>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
