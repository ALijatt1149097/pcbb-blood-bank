// Pieces shared by the appeal screens: one line of the board, the small
// labels, the "bags found" bar and the share buttons.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Ban, Building2, Check, ChevronRight, CircleCheck, CircleX, Clock, Link2, MessageCircle, Share2, type LucideIcon } from 'lucide-react';
import { REQUEST_REASONS } from '../api';
import { canOverseeAppeals, hasOwnAppeals, useAuth } from '../auth';
import { APPEAL_STATE_LABELS, neededByText, shareLink, shareText, timeAgo, type Appeal, type AppealCounts, type AppealState } from '../lib/appeals';
import { bags, today } from '../lib/format';
import { useLoad } from '../lib/hooks';
import { ltr } from '../lib/compatibility';
import { rich, t } from '../lib/i18n';
import { Chip, UrgencyChip } from './supply';
import { CheckedBadge, SharePicture } from './trust';
import { buttonClass, ButtonLink } from './ui';

/** The PCBB drop with a blood group written in it. `faded` is for an appeal that has ended. */
export function GroupDrop({ group, size = 'md', faded = false }: { group: string; size?: 'md' | 'lg'; faded?: boolean }) {
  return (
    <span className={`relative inline-grid shrink-0 place-items-center ${size === 'lg' ? 'h-24 w-[4.5rem]' : 'h-16 w-12'} ${faded ? 'opacity-50' : ''}`}>
      <svg viewBox="6 2 20 28" className="absolute inset-0 h-full w-full" aria-hidden="true">
        <path d="M16 3C11 10 7 15 7 20a9 9 0 0 0 18 0c0-5-4-10-9-17z" fill="#b91c1c" />
      </svg>
      <span dir="ltr" className={`relative font-display font-bold text-white ${size === 'lg' ? 'mt-8 text-2xl' : 'mt-5 text-base'}`} aria-hidden="true">
        {group}
      </span>
    </span>
  );
}

const STATE_LOOK: Record<AppealState, { tone: 'green' | 'amber' | 'grey' | 'red' | 'blue'; icon: LucideIcon }> = {
  OPEN: { tone: 'blue', icon: Clock },
  EXPIRED: { tone: 'grey', icon: Clock },
  FULFILLED: { tone: 'green', icon: CircleCheck },
  CLOSED: { tone: 'grey', icon: Ban },
  REMOVED: { tone: 'red', icon: CircleX },
};

export function AppealStateChip({ state }: { state: AppealState }) {
  return (
    <Chip tone={STATE_LOOK[state].tone} icon={STATE_LOOK[state].icon}>
      {t(APPEAL_STATE_LABELS[state])}
    </Chip>
  );
}

/** Who stands behind the appeal: a hospital, or a person whose identity was checked. Never a name. */
export function PostedBy({ appeal }: { appeal: Pick<Appeal, 'postedBy'> }) {
  const hospital = appeal.postedBy === 'HOSPITAL';
  const Icon = hospital ? Building2 : BadgeCheck;
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-slate-700">
      <Icon className="h-4 w-4 text-brand-700" aria-hidden="true" />
      {hospital ? t('Posted by the hospital') : t('Posted by a verified person')}
    </span>
  );
}

/** "1 of 3 bags found", as words and as a bar. */
export function BagsFound({ appeal }: { appeal: Pick<Appeal, 'unitsNeeded' | 'unitsDonated'> }) {
  const share = Math.min(100, Math.round((appeal.unitsDonated / appeal.unitsNeeded) * 100));
  return (
    <div>
      <p className="text-sm font-medium text-slate-800">
        {t('{found} of {bags} found', { found: appeal.unitsDonated, bags: bags(appeal.unitsNeeded) })}
      </p>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
        <div className="h-full rounded-full bg-green-700" style={{ width: `${share}%` }} />
      </div>
    </div>
  );
}

/** One appeal as a line of a list. The whole line is the link. `extra` adds a line of the list's own under it. */
export function AppealLine({ appeal, extra }: { appeal: Appeal; extra?: React.ReactNode }) {
  const open = appeal.state === 'OPEN';
  return (
    <li className="relative flex items-center gap-4 px-4 py-4 hover:bg-slate-50 sm:gap-5 sm:px-6">
      <GroupDrop group={appeal.bloodGroup} faded={!open} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Link to={`/appeals/${appeal.id}`} className="text-lg font-semibold text-slate-950 after:absolute after:inset-0 after:content-['']">
            {rich('{bags} of {group} {where}', {
              bags: open ? bags(appeal.unitsStillNeeded) : bags(appeal.unitsNeeded),
              group: ltr(appeal.bloodGroup),
              where: <span className="font-normal text-slate-700">{t('at {hospital}', { hospital: appeal.hospitalName })}</span>,
            })}
          </Link>
          {open ? <UrgencyChip urgency={appeal.urgency} /> : <AppealStateChip state={appeal.state} />}
        </p>
        <p className="mt-1 text-sm text-slate-700">
          <bdi>{appeal.city}</bdi>
          {/* "Other" says nothing, so it is left out. */}
          {appeal.reason !== 'OTHER' && ` · ${t(REQUEST_REASONS[appeal.reason] ?? appeal.reason)}`} · {t('needed by {when}', { when: neededByText(appeal.neededBy, today()) })}
          {open && appeal.donorsOffered > 0 && ` · ${appeal.donorsOffered === 1 ? t('1 donor has offered') : t('{n} donors have offered', { n: appeal.donorsOffered })}`}
        </p>
        {appeal.checkedByBank && (
          <p className="mt-1">
            <CheckedBadge appeal={appeal} />
          </p>
        )}
        {extra}
      </div>
      <span className="hidden shrink-0 text-end text-sm text-slate-600 sm:block">{t('Posted {ago}', { ago: timeAgo(appeal.postedAt) })}</span>
      <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
    </li>
  );
}

/**
 * Ways to pass an appeal on. In Pakistan that mostly means WhatsApp, so it
 * comes first. Only what is on the public page is shared: blood group,
 * bags, hospital, city and the link.
 */
export function ShareAppeal({ appeal }: { appeal: Appeal }) {
  const [copied, setCopied] = useState(false);
  const link = shareLink(appeal.id);
  const text = shareText(appeal);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // Copying needs a secure (https) page. The link can still be copied from the address bar.
      setCopied(false);
    }
  }

  return (
    <div>
      <p className="text-sm font-semibold text-slate-900">{t('Pass it on')}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <a
          href={`https://wa.me/?text=${encodeURIComponent(`${text} ${link}`)}`}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonClass('secondary')}
        >
          <MessageCircle className="h-4 w-4" aria-hidden="true" />
          WhatsApp
        </a>
        <button type="button" onClick={copy} className={buttonClass('secondary')}>
          {copied ? <Check className="h-4 w-4 text-green-700" aria-hidden="true" /> : <Link2 className="h-4 w-4" aria-hidden="true" />}
          <span role="status">{copied ? t('Link copied') : t('Copy link')}</span>
        </button>
        {canShare && (
          <button type="button" onClick={() => void navigator.share({ title: t('{group} blood needed', { group: appeal.bloodGroup }), text, url: link }).catch(() => undefined)} className={buttonClass('secondary')}>
            <Share2 className="h-4 w-4" aria-hidden="true" />
            {t('Share')}
          </button>
        )}
      </div>
      <SharePicture appeal={appeal} />
    </div>
  );
}

/**
 * One line on the dashboard about the public appeals: whatever concerns the
 * person who is signed in. It shows nothing when there is nothing to say.
 */
export function AppealsNote({ row = false }: { row?: boolean } = {}) {
  const { user } = useAuth();
  const wanted = user ? hasOwnAppeals(user.role) || canOverseeAppeals(user.role) : false;
  const counts = useLoad<AppealCounts>(wanted ? '/appeals/summary' : null).data;
  if (!user || !counts) return null;

  let line: { text: string; to: string; button: string; alert?: boolean } | null = null;
  if (counts.forYou?.toConfirm) {
    // First, because the donor's own record waits on it.
    line = { text: counts.forYou.toConfirm === 1 ? t('1 person says you gave blood for their appeal.') : t('{n} people say you gave blood for their appeal.', { n: counts.forYou.toConfirm }), to: '/appeals/mine', button: t('Confirm'), alert: true };
  } else if (counts.mine?.toConfirm) {
    line = { text: counts.mine.toConfirm === 1 ? t('1 donor says they gave blood for your appeal.') : t('{n} donors say they gave blood for your appeal.', { n: counts.mine.toConfirm }), to: '/appeals/mine', button: t('Confirm'), alert: true };
  } else if (counts.forYou && counts.forYou.requests > 0) {
    line = { text: counts.forYou.requests === 1 ? t('1 person has asked you directly to donate blood.') : t('{n} people have asked you directly to donate blood.', { n: counts.forYou.requests }), to: '/appeals/mine', button: t('Answer'), alert: true };
  } else if (counts.mine && counts.mine.offersWaiting > 0) {
    line = { text: counts.mine.offersWaiting === 1 ? t('1 donor has offered for your appeals and can be phoned.') : t('{n} donors have offered for your appeals and can be phoned.', { n: counts.mine.offersWaiting }), to: '/appeals/mine', button: t('See them'), alert: true };
  } else if (counts.reported !== undefined) {
    line = {
      text:
        (counts.open === 1 ? t('1 public appeal is open') : t('{n} public appeals are open', { n: counts.open })) +
        (counts.reported > 0 ? (counts.reported === 1 ? t(', and 1 has been reported') : t(', and {n} have been reported', { n: counts.reported })) : '') +
        t('.'),
      to: counts.reported > 0 ? '/appeals/manage?view=reported' : '/appeals/manage',
      button: counts.reported > 0 ? t('Read the reports') : t('Public appeals'),
      alert: counts.reported > 0,
    };
  } else if (counts.forYou?.canHelp) {
    line = {
      text: t(counts.forYou.canHelp === 1 ? '1 person needs blood that you ({group}) can give.' : '{n} people need blood that you ({group}) can give.', { n: counts.forYou.canHelp, group: ltr(counts.forYou.bloodGroup ?? '') }),
      to: `/appeals?give=${encodeURIComponent(counts.forYou.bloodGroup ?? '')}`,
      button: t('See the appeals'),
    };
  } else if (counts.mine && counts.mine.open > 0) {
    line = { text: counts.mine.open === 1 ? t('1 appeal of yours is on the public board.') : t('{n} appeals of yours are on the public board.', { n: counts.mine.open }), to: '/appeals/mine', button: t('My appeals') };
  }
  if (!line) return null;

  return (
    <aside
      aria-label={t('Public appeals')}
      // As a `row` it is one line of the panel the dashboard draws around it, so it brings no frame of its own.
      className={
        row
          ? 'flex flex-wrap items-center justify-between gap-3 px-5 py-4'
          : `mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white px-4 py-3 ${line.alert ? 'border-s-4 border-brand-300 border-s-brand-700' : 'border-slate-200'}`
      }
    >
      <p className={`font-medium ${line.alert ? 'text-brand-900' : 'text-slate-800'}`}>{line.text}</p>
      <ButtonLink to={line.to} variant={line.alert ? 'primary' : 'secondary'}>
        {line.button}
      </ButtonLink>
    </aside>
  );
}
