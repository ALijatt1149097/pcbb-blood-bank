// "Community", for a signed-in donor: where their blood went, the link to
// invite friends, and the university they give blood for.
//
// The page is three short parts under one another, with rows instead of
// boxes, so it reads quickly on a phone.
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Building2, GraduationCap, HeartHandshake, UserPlus } from 'lucide-react';
import { api, errorMessage } from '../api';
import { ShareButtons } from '../components/community';
import { Alert, Button, Field, PageTitle, Select } from '../components/ui';
import {
  announceCommunityChange, count, impactMessage, INVITE_HANDED_IN, inviteLink, inviteMessage, ordinal, readInviteCode, spellCode, whatsAppLink,
  type CampusInfo, type CommunityInfo, type ImpactInfo, type InviteInfo,
} from '../lib/community';
import { formatDate } from '../lib/format';
import { useLoad } from '../lib/hooks';

/** One part of the page: an icon, a heading, and what belongs to it. */
function Part({ id, icon, title, children }: { id: string; icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-title`} id={id} className="scroll-mt-24 border-t border-slate-200 py-8 first:border-t-0 first:pt-0">
      <h2 id={`${id}-title`} className="flex items-center gap-2.5 text-xl font-bold">
        <span className="text-brand-700" aria-hidden="true">
          {icon}
        </span>
        {title}
      </h2>
      <div className="mt-4 max-w-3xl">{children}</div>
    </section>
  );
}

// -------------------------------------------------------------- Your impact

function Impact({ impact, inviteCode }: { impact: ImpactInfo; inviteCode: string }) {
  const { donations, reached, updates } = impact;
  return (
    <Part id="impact" icon={<HeartHandshake className="h-6 w-6" />} title="Where your blood went">
      {reached > 0 ? (
        <p className="text-lg text-slate-800">
          <strong className="font-semibold">
            {reached} of your {count(donations, 'donation')}
          </strong>{' '}
          {reached === 1 ? 'has' : 'have'} reached a hospital.
        </p>
      ) : (
        <p className="text-lg text-slate-800">
          {donations === 0
            ? 'When you have given blood and it reaches a hospital, you will be told here.'
            : 'Nothing to report yet. When blood you gave reaches a hospital, you will be told here.'}
        </p>
      )}

      {updates.length > 0 && (
        <ul className="mt-5 divide-y divide-slate-200 border-y border-slate-200">
          {updates.map((update) => (
            <li key={`${update.donatedOn}-${update.reachedOn}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4">
              <img src="/drop.svg" alt="" className="h-8 w-8 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-slate-900">
                  Reached {update.hospital ? `${update.hospital}, ${update.city}` : `a hospital in ${update.city}`}
                  {update.isNew && (
                    <span className="ml-2 rounded-full bg-brand-600 px-2 py-0.5 align-middle text-xs font-bold uppercase tracking-wide text-white">New</span>
                  )}
                </p>
                <p className="text-sm text-slate-600">
                  On {formatDate(update.reachedOn)}. You gave it on {formatDate(update.donatedOn)}.
                </p>
              </div>
              <a
                href={whatsAppLink(impactMessage(update, inviteCode))}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center font-medium text-blue-800 underline"
              >
                Tell friends<span className="sr-only"> on WhatsApp about the blood that reached {update.city} on {formatDate(update.reachedOn)}</span>
              </a>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-4 text-sm text-slate-600">
        You are told when a hospital confirms the blood arrived, never who received it. Blood can wait in stock for
        up to five weeks, and not every bag is needed in that time, so some donations never show here.
      </p>
    </Part>
  );
}

// ------------------------------------------------------------ Invite friends

function EnterCode({ until, onJoined }: { until: string | null; onJoined: (invite: InviteInfo) => void }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    const tidy = readInviteCode(code);
    if (!tidy) return setError('An invite code is 8 letters and digits, for example K7QM-2XPD');
    setBusy(true);
    try {
      onJoined(await api<InviteInfo>('/community/invite/accept', { method: 'POST', body: { code: tidy } }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-6 max-w-md" noValidate>
      <Field
        id="friend-code"
        label="Did a friend invite you? Enter their code"
        hint={until ? `You can do this until ${formatDate(until)}.` : undefined}
        error={error || undefined}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        placeholder="K7QM-2XPD"
        value={code}
        onChange={(e) => setCode(e.target.value)}
      />
      <Button type="submit" variant="secondary" disabled={busy} className="mt-3">
        {busy ? 'Checking…' : 'Use this code'}
      </Button>
    </form>
  );
}

function Invites({ invite, onChange }: { invite: InviteInfo; onChange: (invite: InviteInfo) => void }) {
  const link = inviteLink(invite.code);
  const { inviterPoints, friendPoints } = invite.rules;
  return (
    <Part id="invite" icon={<UserPlus className="h-6 w-6" />} title="Invite friends">
      <p className="text-lg text-slate-800">
        Send your link to a friend. When they give blood for the first time, you earn{' '}
        <strong className="font-semibold">{inviterPoints} points</strong> and they earn{' '}
        <strong className="font-semibold">{friendPoints}</strong>.
      </p>

      <div className="mt-5">
        <label htmlFor="invite-link" className="block text-sm font-medium text-slate-800">
          Your invite link
        </label>
        <input
          id="invite-link"
          readOnly
          value={link}
          onFocus={(e) => e.target.select()}
          aria-describedby="invite-link-hint"
          className="mt-1 block min-h-11 w-full max-w-xl rounded-lg border border-slate-500 bg-slate-50 px-3 font-mono text-sm"
        />
        <p id="invite-link-hint" className="mt-1 text-sm text-slate-600">
          Your code is <span className="font-mono font-semibold text-slate-900">{spellCode(invite.code)}</span>. The link holds this code only, nothing about you.
        </p>
      </div>
      <div className="mt-4">
        <ShareButtons text={inviteMessage(invite.code, friendPoints)} copyText={link} subject="Give blood with PCBB" />
      </div>

      <dl className="mt-7 grid max-w-xl grid-cols-3 gap-4">
        {[
          { label: invite.joined === 1 ? 'friend joined' : 'friends joined', value: invite.joined },
          { label: invite.donated === 1 ? 'has given blood' : 'have given blood', value: invite.donated },
          { label: 'points earned', value: invite.points },
        ].map((fact) => (
          <div key={fact.label} className="flex flex-col-reverse">
            <dt className="text-sm text-slate-600">{fact.label}</dt>
            <dd className="text-3xl font-bold tabular-nums text-slate-900">{fact.value}</dd>
          </div>
        ))}
      </dl>

      {invite.friends.length > 0 && (
        <>
          <ul className="mt-5 max-w-xl divide-y divide-slate-200 border-y border-slate-200 text-sm">
            {invite.friends.map((friend, index) => (
              <li key={index} className="flex items-center justify-between gap-4 py-2.5">
                <span className="text-slate-800">A friend joined on {formatDate(friend.joinedOn)}</span>
                {friend.donated ? (
                  <span className="font-semibold text-green-800">Has given blood · +{inviterPoints}</span>
                ) : (
                  <span className="text-slate-600">Not given blood yet</span>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-slate-600">Friends are not named here. Your link can travel further than the people you sent it to.</p>
        </>
      )}

      {invite.invited && (
        <p className="mt-6 text-slate-800">
          You joined through a friend's invite on {formatDate(invite.invited.joinedOn)}.{' '}
          {invite.invited.bonusEarned
            ? `You have given blood since, so you both earned your points.`
            : `You each earn your points when you first give blood.`}
        </p>
      )}
      {invite.canEnterCode && <EnterCode until={invite.enterCodeUntil} onJoined={onChange} />}
    </Part>
  );
}

// ----------------------------------------------------------- Your university

function University({ campus, onChange }: { campus: CampusInfo; onChange: (campus: CampusInfo) => void }) {
  const [choice, setChoice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { current, standing, changeFrom } = campus;
  const chosen = campus.options.find((option) => option.id === choice);

  async function save(campusId: string | null) {
    setError('');
    setBusy(true);
    try {
      onChange(await api<CampusInfo>('/community/campus', { method: 'PUT', body: { campusId } }));
      setChoice('');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!choice) return setError('Choose a university from the list');
    void save(choice);
  }

  // Grouped by city, so a long list is quick to scan.
  const cities = [...new Set(campus.options.map((option) => option.city))].sort();
  const picker = (label: string, button: string) => (
    <form onSubmit={submit} className="max-w-xl" noValidate>
      <Select
        id="campus"
        label={label}
        hint={`You can change it once every ${campus.changeDays} days. PCBB does not check that you study there.`}
        error={error || undefined}
        value={choice}
        onChange={(e) => setChoice(e.target.value)}
      >
        <option value="">Choose…</option>
        {cities.map((city) => (
          <optgroup key={city} label={city}>
            {campus.options
              .filter((option) => option.city === city && option.id !== current?.id)
              .map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
          </optgroup>
        ))}
      </Select>
      <Button type="submit" disabled={busy} className="mt-3">
        {busy ? 'Saving…' : chosen ? `${button} ${chosen.name}` : button}
      </Button>
    </form>
  );

  return (
    <Part id="university" icon={<GraduationCap className="h-6 w-6" />} title="Your university">
      {!current ? (
        <>
          <p className="mb-5 text-lg text-slate-800">
            Give blood for your university. Every donation you make counts for it on the{' '}
            <Link to="/leaderboard" className="font-medium text-blue-800 underline">
              university leaderboard
            </Link>
            .
          </p>
          {picker('Which university do you give blood for?', 'Join')}
        </>
      ) : (
        <>
          <p className="flex items-start gap-3 text-lg text-slate-800">
            <Building2 className="mt-1 h-5 w-5 shrink-0 text-slate-500" aria-hidden="true" />
            <span>
              <strong className="font-semibold">{current.name}</strong>
              <span className="block text-base text-slate-600">{current.city}</span>
            </span>
          </p>
          {standing && (
            <p className="mt-3 text-slate-800">
              {standing.listed && standing.rank !== null ? (
                <>
                  <strong className="font-semibold">{ordinal(standing.rank)}</strong> of {count(standing.of, 'university', 'universities')} this year,
                  with {count(standing.donations ?? 0, 'donation')} from {count(standing.members, 'member')}.
                </>
              ) : standing.needs > 0 ? (
                <>
                  {count(standing.members, 'member')} so far. It appears on the leaderboard with{' '}
                  <strong className="font-semibold">{standing.needs} more</strong>, so invite classmates with your link above.
                </>
              ) : (
                <>It will appear on the leaderboard within a minute.</>
              )}{' '}
              <Link to="/leaderboard" className="font-medium text-blue-800 underline">
                See the leaderboard
              </Link>
            </p>
          )}
          <details className="mt-5">
            <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium text-blue-800 underline">Change or leave</summary>
            <div className="mt-3 space-y-4">
              {changeFrom ? (
                <p className="text-slate-700">
                  You can change your university again on {formatDate(changeFrom)}. It can be changed once every {campus.changeDays} days.
                </p>
              ) : (
                <>
                  {picker('Move to another university', 'Move to')}
                  <Button type="button" variant="secondary" disabled={busy} onClick={() => void save(null)}>
                    Leave {current.name}
                  </Button>
                </>
              )}
            </div>
          </details>
        </>
      )}
    </Part>
  );
}

// ------------------------------------------------------------------ The page

export function Community() {
  const { data, error, reload, put } = useLoad<CommunityInfo>('/community');

  // An invite code that was waiting in this browser may be handed in while
  // this page is open (see InviteCarryOver). Show the result when it is.
  useEffect(() => {
    window.addEventListener(INVITE_HANDED_IN, reload);
    return () => window.removeEventListener(INVITE_HANDED_IN, reload);
  }, [reload]);

  // Opening the page counts as reading the updates. The ones that were new
  // keep their "New" mark for this visit; the menu's number goes.
  const unseen = data?.impact.unseen ?? 0;
  useEffect(() => {
    if (unseen === 0) return;
    let current = true;
    api('/community/impact/seen', { method: 'POST' })
      .then(() => {
        if (!current) return;
        put((now) => (now ? { ...now, impact: { ...now.impact, unseen: 0 } } : now));
        announceCommunityChange();
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [unseen, put]);

  return (
    <>
      <PageTitle title="Community" />
      {error && <Alert>{error}</Alert>}
      {!data && !error && <p className="text-slate-600">Loading…</p>}
      {data && (
        <div>
          <Impact impact={data.impact} inviteCode={data.invite.code} />
          <Invites invite={data.invite} onChange={(invite) => put({ ...data, invite })} />
          <University campus={data.campus} onChange={(campus) => put({ ...data, campus })} />
        </div>
      )}
    </>
  );
}
