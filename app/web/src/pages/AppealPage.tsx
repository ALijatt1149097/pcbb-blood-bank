// One blood appeal. Everyone sees the same public part: what is needed and
// where. What comes on top depends on who is looking, and the server decides
// all of it (`appeal.viewer`):
//
//   a visitor                   how to offer: sign in, or become a donor
//   a donor                     "I can donate", and after that who to phone
//   the person who posted it    the donors who offered, donors to ask directly,
//                               and the ways to change or close the appeal
//   the blood bank              who posted it, the reports, and "take it down"
import { msg, rich, screenLang, t } from '../lib/i18n';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarClock, Flag, Hospital, Lock, Phone, UserRoundSearch } from 'lucide-react';
import { api, BLOOD_GROUPS, errorMessage, REQUEST_REASONS, URGENCY_LABELS, type Urgency } from '../api';
import { useAuth } from '../auth';
import { AppealStateChip, BagsFound, GroupDrop, PostedBy, ShareAppeal } from '../components/appeals';
import { CheckControl, CheckedBadge } from '../components/trust';
import { Container } from '../components/home/parts';
import { LivePanel } from '../components/live/LivePanel';
import { PublicShell } from '../components/home/PublicShell';
import { Facts, UrgencyChip } from '../components/supply';
import { Alert, BloodBadge, Button, buttonClass, ButtonLink, Field, Select } from '../components/ui';
import {
  aGroup,
  EXPERIENCE_LABELS, neededByText, REPORT_REASONS, timeAgo, type AppealDetail, type AppealOffer, type AppealViewer, type MatchingDonors,
} from '../lib/appeals';
import { donorsFor, ltr, type BloodGroup } from '../lib/compatibility';
import { addDays } from '../lib/eligibility';
import { bags, formatDate, formatDateTime, today } from '../lib/format';
import { useDocumentTitle, useLoad } from '../lib/hooks';

/** "an A+" in English. In Urdu the group alone, kept the right way round. */
const forGroup = (group: string): string => (screenLang() === 'ur' ? ltr(group) : aGroup(group));

type Done = (appeal: AppealDetail, message: string) => void;
const textLink = 'font-medium text-blue-800 underline';

/** Sends one step to the API and hands the appeal that comes back to the page. */
function useStep(appeal: AppealDetail, onDone: Done) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(path: string, body: object, message: string, method = 'POST') {
    setError('');
    setBusy(true);
    try {
      onDone(await api<AppealDetail>(`/appeals/${appeal.id}${path}`, { method, body }), message);
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, setError, run };
}

/** A panel beside or under the appeal. Kept plain: a heading and its content. */
function Panel({ title, children, id }: { title: string; children: ReactNode; id?: string }) {
  return (
    <section aria-labelledby={id} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 id={id} className="text-lg font-semibold text-slate-950">
        {title}
      </h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

// ------------------------------------------------------- "Gave blood"
//
// A donation given for an appeal goes on the donor's record when both the
// person who posted the appeal and the donor have said it happened. Either
// may say it first, and whoever does names the day.

/** Asks for the day the blood was given, then sends it. Today is filled in. */
function GaveDay({ id, from, busy, button, onSave, onCancel }: { id: string; from: string; busy: boolean; button: string; onSave: (day: string) => void; onCancel: () => void }) {
  const last = today();
  // Not before the donor offered, and not more than two weeks back.
  const first = [from.slice(0, 10), addDays(last, -14)].sort().pop()!;
  const [day, setDay] = useState(last);
  return (
    <form
      className="flex w-full flex-wrap items-end gap-2"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onSave(day);
      }}
    >
      <Field id={id} label={t('Day the blood was given')} type="date" min={first > last ? last : first} max={last} value={day} onChange={(e) => setDay(e.target.value)} />
      <Button type="submit" disabled={busy || !day}>
        {busy ? t('Saving…') : button}
      </Button>
      <Button type="button" variant="secondary" onClick={onCancel}>
        {t('Cancel')}
      </Button>
    </form>
  );
}

/** True once "gave blood" has been said by either of the two, so the donor sees that instead of the offer. */
const hasGaveAnswer = (viewer: AppealViewer): boolean =>
  Boolean(viewer.can.confirmGave) || ['RECORDED', 'NOT_RECORDED', 'WAITING_FOR_OWNER'].includes(viewer.offer?.gave?.state ?? 'NONE');

/** The donor's side of it. */
function GavePanel({ appeal, viewer, onDone }: { appeal: AppealDetail; viewer: AppealViewer; onDone: Done }) {
  const step = useStep(appeal, onDone);
  const gave = viewer.offer?.gave;
  const on = gave?.on ? ` ${t('on {date}', { date: formatDate(gave.on) })}` : '';
  const error = step.error && <div className="mb-3"><Alert>{step.error}</Alert></div>;
  const yes = () => void step.run('/offers/gave', { confirm: true }, t('Thank you. Your answer was saved.'));

  if (gave?.state === 'RECORDED') {
    return (
      <Panel title={t('You gave blood for this appeal')} id="offer-title">
        <p className="text-slate-800">{t('Thank you. Your donation{on} is on your record, and counts towards your next donation date and your points.', { on })}</p>
        {gave.gift && (
          <ButtonLink to="/gifts" variant="secondary" className="mt-4">
            {t('Your thank-you gift')}
          </ButtonLink>
        )}
      </Panel>
    );
  }
  if (gave?.state === 'NOT_RECORDED') {
    return (
      <Panel title={t('You gave blood for this appeal')} id="offer-title">
        {error}
        <p className="text-slate-800">{t('Thank you. Both of you confirmed it{on}, but it could not go on your record:', { on })}</p>
        <p className="mt-2 font-medium text-slate-950">{gave.problem ?? t('Please speak to the blood bank.')}</p>
        {viewer.can.denyGave && (
          <Button variant="secondary" className="mt-4" disabled={step.busy} onClick={() => void step.run('/offers/not-given', {}, t('Saved: you did not give blood for this appeal.'))}>
            {t('I did not give blood')}
          </Button>
        )}
      </Panel>
    );
  }
  if (gave?.state === 'WAITING_FOR_OWNER') {
    return (
      <Panel title={t('You said you gave blood')} id="offer-title">
        {error}
        <p className="text-slate-800">{t('Thank you. It goes on your record{on} when the person who posted this appeal confirms it.', { on })}</p>
        {viewer.can.takeBackGave && (
          <Button variant="secondary" className="mt-4" disabled={step.busy} onClick={() => void step.run('/offers/not-given', {}, t('Taken back.'))}>
            {t('Take it back')}
          </Button>
        )}
      </Panel>
    );
  }
  if (viewer.can.confirmGave) {
    const saidNo = gave?.state === 'DONOR_SAYS_NO';
    return (
      <Panel title={t('Did you give blood?')} id="offer-title">
        {error}
        <p className="text-slate-800">
          {saidNo
            ? t('You answered that you did not give blood for this appeal. Nothing was put on your record.')
            : t('The person who posted this appeal says you gave blood{on}. Say yes and it goes on your record.', { on })}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button disabled={step.busy} onClick={yes}>
            {step.busy ? t('Saving…') : saidNo ? t('I did give blood') : t('Yes, I gave blood')}
          </Button>
          {viewer.can.denyGave && (
            <Button variant="secondary" disabled={step.busy} onClick={() => void step.run('/offers/not-given', {}, t('Saved: you did not give blood. Nothing was put on your record.'))}>
              {t('No, I did not')}
            </Button>
          )}
        </div>
      </Panel>
    );
  }
  return null;
}

// --------------------------------------------------- A donor: "I can donate"

/** Who to phone, shown to a donor whose offer stands. */
function Contact({ contact }: { contact: NonNullable<AppealViewer['contact']> }) {
  return (
    <div className="rounded-xl border border-green-300 bg-green-50 p-4">
      <p className="text-sm text-green-950">{t('Ask for')}</p>
      <p className="text-lg font-semibold text-slate-950"><bdi>{contact.name}</bdi></p>
      <a href={`tel:${contact.phone.replace(/-/g, '')}`} className="mt-1 inline-flex min-h-11 items-center gap-2 text-xl font-bold tabular-nums text-blue-800 underline">
        <Phone className="h-5 w-5" aria-hidden="true" />
        <bdi>{contact.phone}</bdi>
      </a>
      {contact.note && <p className="mt-1 text-sm text-slate-800">{contact.note}</p>}
    </div>
  );
}

function OfferPanel({ appeal, viewer, onDone }: { appeal: AppealDetail; viewer: AppealViewer; onDone: Done }) {
  const step = useStep(appeal, onDone);
  const [agree, setAgree] = useState(false);
  const [saying, setSaying] = useState(false);
  const asked = viewer.offer?.status === 'INVITED';
  if (hasGaveAnswer(viewer)) return <GavePanel appeal={appeal} viewer={viewer} onDone={onDone} />;

  function offer(event: FormEvent) {
    event.preventDefault();
    if (!agree) return step.setError(t('Tick the box first, so the two of you can phone each other'));
    void step.run('/offers', { agree: true }, t('Thank you. Your offer was sent, and you can now phone the person who posted this appeal.'));
  }

  // The offer stands: this is who to phone.
  if (viewer.offer?.status === 'OFFERED' && viewer.contact) {
    return (
      <Panel title={t('You offered to donate')} id="offer-title">
        {step.error && <div className="mb-3"><Alert>{step.error}</Alert></div>}
        <Contact contact={viewer.contact} />
        <p className="mt-3 text-sm text-slate-700">
          {t('They can see your name and number too, and may phone you first. The hospital checks your health and your blood before you give.')}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {saying ? (
            <GaveDay
              id="gave-day"
              from={viewer.offer.at}
              busy={step.busy}
              button={t('Confirm')}
              onCancel={() => setSaying(false)}
              onSave={(day) => void step.run('/offers/gave', { confirm: true, donatedOn: day }, t('Thank you. The person who posted this appeal was asked to confirm it.'))}
            />
          ) : (
            <>
              {viewer.can.sayGave && <Button onClick={() => setSaying(true)}>{t('I gave blood')}</Button>}
              {viewer.can.withdraw && (
                <Button variant="secondary" disabled={step.busy} onClick={() => void step.run('/offers/withdraw', {}, t('Your offer was taken back. Your number is no longer shown.'))}>
                  {step.busy ? t('Saving…') : t('I cannot donate after all')}
                </Button>
              )}
            </>
          )}
        </div>
      </Panel>
    );
  }

  if (viewer.offer?.status === 'DONATED') {
    return (
      <Panel title={t('You gave blood for this appeal')} id="offer-title">
        <p className="text-slate-800">{t('Thank you. The person who posted the appeal confirmed your donation.')}</p>
      </Panel>
    );
  }

  if (!viewer.canOffer) {
    return (
      <Panel title={t('Can you donate?')} id="offer-title">
        <p className="text-slate-800">{viewer.whyNot}.</p>
        {appeal.state === 'OPEN' && (
          <p className="mt-2 text-sm text-slate-700">
            {rich('You can still help by passing the appeal on, or look at the {link}.', {
              link: (
                <Link to="/appeals" className={textLink}>
                  {t('other appeals')}
                </Link>
              ),
            })}
          </p>
        )}
      </Panel>
    );
  }

  return (
    <Panel title={asked ? t('You were asked to donate') : t('Can you donate?')} id="offer-title">
      <form onSubmit={offer} noValidate>
        {step.error && <div className="mb-3"><Alert>{step.error}</Alert></div>}
        {asked && <p className="mb-3 text-slate-800">{t('The person who posted this appeal asked you directly, because your blood suits the patient.')}</p>}
        <label className="flex min-h-11 items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>
            <span className="font-medium text-slate-900">{t('Share my name and phone number with the person who posted this appeal')}</span>
            <span className="block text-slate-600">{t('You get theirs in return. Nobody else sees either, and both stop being shown when the appeal ends.')}</span>
          </span>
        </label>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button type="submit" disabled={step.busy}>
            {step.busy ? t('Sending…') : asked ? t('Yes, I can donate') : t('I can donate')}
          </Button>
          {viewer.can.decline && (
            <Button type="button" variant="secondary" disabled={step.busy} onClick={() => void step.run('/offers/decline', {}, t('Thank you for answering. They were told that a donor cannot, not who.'))}>
              {t('No, I cannot')}
            </Button>
          )}
        </div>
      </form>
    </Panel>
  );
}

/** What a visitor sees in place of the offer button. */
function VisitorPanel({ appeal }: { appeal: AppealDetail }) {
  const here = `/appeals/${appeal.id}`;
  if (appeal.state !== 'OPEN') {
    return (
      <Panel title={t('This appeal has ended')} id="offer-title">
        <p className="text-slate-800">{appeal.state === 'FULFILLED' ? t('The blood was found. Thank you to everyone who came forward.') : t('It is no longer on the board.')}</p>
        <ButtonLink to="/appeals" variant="secondary" className="mt-4">
          {t('See the open appeals')}
        </ButtonLink>
      </Panel>
    );
  }
  return (
    <Panel title={t('Can you donate?')} id="offer-title">
      <p className="text-slate-800">{t('Sign in to offer. Phone numbers are shared only between you and the person who posted this appeal.')}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Link to="/login" state={{ from: here }} className={buttonClass()}>
          {t('Sign in to offer')}
        </Link>
        <ButtonLink to="/register" variant="secondary">
          {t('Become a donor')}
        </ButtonLink>
      </div>
    </Panel>
  );
}

// ------------------------------------------ The owner: donors, asking, closing

const OFFER_WORDS: Record<AppealOffer['status'], string> = {
  INVITED: msg('Asked directly, waiting for an answer'),
  DECLINED: msg('Cannot this time'),
  OFFERED: msg('Offered to donate'),
  WITHDRAWN: msg('Took the offer back'),
  DONATED: msg('Gave blood'),
  NOT_NEEDED: msg('Not needed'),
};

function Donors({ appeal, viewer, onDone }: { appeal: AppealDetail; viewer: AppealViewer; onDone: Done }) {
  const step = useStep(appeal, onDone);
  const offers = viewer.offers ?? [];
  const mark = (offer: AppealOffer, status: string, message: string, donatedOn?: string) =>
    void step.run(`/offers/${offer.id}/mark`, donatedOn ? { status, donatedOn } : { status }, message);
  const open = appeal.state === 'OPEN' || appeal.state === 'EXPIRED';
  // The donor whose "gave blood" day is being asked for.
  const [dayFor, setDayFor] = useState('');
  // Without the server's word on it (an older answer), the buttons follow the offer's status while the appeal is open.
  const canOf = (offer: AppealOffer) => {
    const mine = open && Boolean(appeal.viewer?.can.close);
    return offer.can ?? { gave: mine && offer.status === 'OFFERED', notNeeded: mine && offer.status === 'OFFERED', undo: mine && (offer.status === 'DONATED' || offer.status === 'NOT_NEEDED') };
  };
  const on = (offer: AppealOffer) => (offer.donatedOn ? ` ${t('on {date}', { date: formatDate(offer.donatedOn) })}` : '');
  const words = (offer: AppealOffer): string => {
    if (offer.gave === 'WAITING_FOR_OWNER') return t('Says they gave blood{on}', { on: on(offer) });
    if (offer.gave === 'WAITING_FOR_DONOR') return t('Gave blood{on}, waiting for the donor to confirm', { on: on(offer) });
    if (offer.gave === 'DONOR_SAYS_NO') return t('You said they gave blood. The donor says they did not');
    if (offer.gave === 'RECORDED' || offer.gave === 'NOT_RECORDED') return t('Gave blood{on}, confirmed by the donor', { on: on(offer) });
    return t(OFFER_WORDS[offer.status]);
  };

  return (
    <Panel title={t('Donors ({n})', { n: offers.length })} id="donors-title">
      {step.error && <div className="mb-3"><Alert>{step.error}</Alert></div>}
      {offers.length === 0 ? (
        <p className="text-slate-700">{t('No donor has come forward yet. Pass the appeal on, or ask a matching donor directly below.')}</p>
      ) : (
        <ul className="divide-y divide-slate-200">
          {offers.map((offer) => (
            <li key={offer.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
              <BloodBadge group={offer.bloodGroup} />
              {/* The words keep a readable width, so on a phone the buttons move to a line of their own. */}
              <div className="min-w-48 flex-1">
                <p className="font-semibold text-slate-950"><bdi>{offer.name ?? t('A donor in {city}', { city: offer.city })}</bdi></p>
                <p className="text-sm text-slate-700">
                  {words(offer)}
                  {offer.name && <> · <bdi>{offer.city}</bdi></>} · {timeAgo(offer.at)}
                </p>
                {offer.phone && (
                  <a href={`tel:${offer.phone.replace(/-/g, '')}`} className="mt-0.5 inline-flex min-h-9 items-center gap-1.5 font-semibold tabular-nums text-blue-800 underline">
                    <Phone className="h-4 w-4" aria-hidden="true" />
                    <bdi>{offer.phone}</bdi>
                  </a>
                )}
              </div>
              {dayFor === offer.id ? (
                <GaveDay
                  id={`gave-day-${offer.id}`}
                  from={offer.at}
                  busy={step.busy}
                  button={t('Confirm')}
                  onCancel={() => setDayFor('')}
                  onSave={(day) => {
                    setDayFor('');
                    mark(offer, 'DONATED', t("Saved. It goes on {name}'s record when they confirm it.", { name: offer.name ?? '' }), day);
                  }}
                />
              ) : (
                <div className="flex flex-wrap gap-2">
                  {canOf(offer).gave &&
                    (offer.gave === 'WAITING_FOR_OWNER' ? (
                      <Button disabled={step.busy} onClick={() => mark(offer, 'DONATED', t('Confirmed: {name} gave blood. It is on their record.', { name: offer.name ?? '' }))}>
                        {t('Yes, they gave blood')}
                      </Button>
                    ) : (
                      <Button disabled={step.busy} onClick={() => setDayFor(offer.id)}>
                        {t('Gave blood')}
                      </Button>
                    ))}
                  {canOf(offer).notNeeded && (
                    <Button variant="secondary" disabled={step.busy} onClick={() => mark(offer, 'NOT_NEEDED', t('{name} was told they are not needed. Their number is no longer shown.', { name: offer.name ?? '' }))}>
                      {t('Not needed')}
                    </Button>
                  )}
                  {canOf(offer).undo && (
                    <Button variant="secondary" disabled={step.busy} onClick={() => mark(offer, 'OFFERED', t('Undone.'))}>
                      {t('Undo')}
                    </Button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/** How many matching donors are listed before "Show more". */
const FIRST_DONORS = 5;

/** Matching donors the owner may ask directly. They are shown without a name. */
function AskDonors({ appeal, viewer, onDone }: { appeal: AppealDetail; viewer: AppealViewer; onDone: Done }) {
  const step = useStep(appeal, onDone);
  const list = useLoad<MatchingDonors>(`/appeals/${appeal.id}/donors`);
  // The best few first. The rest are one press away, so the page stays short.
  const [showAll, setShowAll] = useState(false);
  const donors = list.data?.donors ?? [];
  const shown = showAll ? donors : donors.slice(0, FIRST_DONORS);

  async function ask(handle: string) {
    if (await step.run('/donors/ask', { handle }, t('Your request was sent. The donor will find it in their account, and you will see their answer here.'))) list.reload();
  }

  return (
    <Panel title={t('Ask a donor directly')} id="ask-title">
      {step.error && <div className="mb-3"><Alert>{step.error}</Alert></div>}
      {list.error && <Alert>{list.error}</Alert>}
      {list.data && !list.data.canAsk && <p className="text-slate-700">{list.data.whyNot}.</p>}
      {list.data?.canAsk && (
        <>
          <p className="flex items-start gap-2 text-sm text-slate-700">
            <UserRoundSearch className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
            <span>
              {t('Donors who can give to {group} patient today and have agreed to be asked. You see a name and a number only when a donor says yes. You can ask {n} more.', {
                group: forGroup(appeal.bloodGroup),
                n: viewer.directRequestsLeft ?? 0,
              })}
            </span>
          </p>
          {donors.length === 0 ? (
            <p className="mt-3 text-slate-700">{t('No matching donor is available to ask right now.')}</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-200">
              {shown.map((donor) => (
                <li key={donor.handle} className="flex items-center gap-4 py-3 last:pb-0">
                  <BloodBadge group={donor.bloodGroup} />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-slate-950">
                      {t('Donor in {city}', { city: donor.city })}
                      {donor.sameCity && <span className="font-normal text-slate-700"> · {t('same city')}</span>}
                    </p>
                    <p className="text-sm text-slate-700">
                      {t(EXPERIENCE_LABELS[donor.experience])}
                      {` · ${donor.sameGroup ? t('same blood group') : t('a safe group for this patient')}`}
                    </p>
                  </div>
                  <Button variant="secondary" disabled={step.busy} onClick={() => void ask(donor.handle)}>
                    {t('Ask')} <span className="sr-only">{t('this {group} donor in {city}', { group: ltr(donor.bloodGroup), city: donor.city })}</span>
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {donors.length > shown.length && (
            <div className="mt-3">
              <Button variant="secondary" onClick={() => setShowAll(true)}>
                {t('Show {n} more', { n: donors.length - shown.length })}
              </Button>
            </div>
          )}
          {showAll && list.data.total > donors.length && (
            <p className="mt-3 text-sm text-slate-600">{t('Showing the {n} best matches of {total}.', { n: donors.length, total: list.data.total })}</p>
          )}
        </>
      )}
    </Panel>
  );
}

const URGENCIES: Urgency[] = ['ROUTINE', 'URGENT', 'EMERGENCY'];

function ChangeOrClose({ appeal, onDone }: { appeal: AppealDetail; onDone: Done }) {
  const step = useStep(appeal, onDone);
  const [units, setUnits] = useState(String(appeal.unitsNeeded));
  const [urgency, setUrgency] = useState<Urgency>(appeal.urgency);
  const [neededBy, setNeededBy] = useState(appeal.neededBy);
  const [closing, setClosing] = useState(false);
  const expired = appeal.state === 'EXPIRED';

  function save(event: FormEvent) {
    event.preventDefault();
    const wanted = Number(units);
    if (!Number.isInteger(wanted) || wanted < 1) return step.setError(t('Enter a whole number of bags'));
    void step.run('', { unitsNeeded: wanted, urgency, neededBy }, expired ? t('Saved. Your appeal is back on the board.') : t('Saved.'), 'PATCH');
  }

  return (
    <Panel title={expired ? t('Still needed? Set a new date') : t('Change or close')} id="change-title">
      {step.error && <div className="mb-3"><Alert>{step.error}</Alert></div>}
      <form onSubmit={save} className="grid grid-cols-1 gap-4 sm:grid-cols-3" noValidate>
        <Field id="edit-units" label={t('Bags needed')} type="number" inputMode="numeric" min={1} max={10} value={units} onChange={(e) => setUnits(e.target.value)} />
        <Select id="edit-urgency" label={t('How urgent')} value={urgency} onChange={(e) => setUrgency(e.target.value as Urgency)}>
          {URGENCIES.map((u) => (
            <option key={u} value={u}>
              {t(URGENCY_LABELS[u])}
            </option>
          ))}
        </Select>
        <Field id="edit-date" label={t('Needed by')} type="date" min={today()} max={addDays(today(), 14)} value={neededBy} onChange={(e) => setNeededBy(e.target.value)} />
        <div className="sm:col-span-3">
          <Button type="submit" variant="secondary" disabled={step.busy}>
            {step.busy ? t('Saving…') : t('Save changes')}
          </Button>
        </div>
      </form>

      <div className="mt-5 border-t border-slate-200 pt-5">
        {closing ? (
          <div className="rounded-lg border border-slate-300 bg-slate-50 p-4 text-sm">
            <p className="font-medium">{t('Close this appeal? It leaves the board, and phone numbers stop being shown to both sides.')}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button disabled={step.busy} onClick={() => void step.run('/close', { outcome: 'FULFILLED' }, t('Closed: the blood was found. Thank you for telling everyone.'))}>
                {t('Yes, the blood was found')}
              </Button>
              <Button variant="secondary" disabled={step.busy} onClick={() => void step.run('/close', { outcome: 'CLOSED' }, t('Closed. The appeal is off the board.'))}>
                {t('Yes, it is no longer needed')}
              </Button>
              <Button variant="secondary" onClick={() => setClosing(false)}>
                {t('No, keep it open')}
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="secondary" onClick={() => setClosing(true)}>
            {t('Close this appeal…')}
          </Button>
        )}
      </div>
    </Panel>
  );
}

// ---------------------------------------------- Reports and the blood bank

function Report({ appeal, viewer, onDone }: { appeal: AppealDetail; viewer: AppealViewer; onDone: Done }) {
  const step = useStep(appeal, onDone);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');

  if (viewer.reported) return <p className="text-sm text-slate-700" role="status">{t('You reported this appeal. The blood bank will look at it.')}</p>;
  if (!open) {
    return (
      <button type="button" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-slate-700 underline hover:text-slate-950" onClick={() => setOpen(true)}>
        <Flag className="h-4 w-4" aria-hidden="true" />
        {t('Something wrong? Report this appeal')}
      </button>
    );
  }

  function send(event: FormEvent) {
    event.preventDefault();
    if (!reason) return step.setError(t('Choose what is wrong'));
    void step.run('/report', { reason, note: note.trim() || null }, t('Thank you. Your report went to the blood bank.'));
  }

  return (
    <form onSubmit={send} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6" noValidate>
      {step.error && <Alert>{step.error}</Alert>}
      <Select id="report-reason" label={t('What is wrong with this appeal?')} value={reason} onChange={(e) => setReason(e.target.value)}>
        <option value="">{t('Choose…')}</option>
        {Object.entries(REPORT_REASONS).map(([value, label]) => (
          <option key={value} value={value}>
            {t(label)}
          </option>
        ))}
      </Select>
      <Field id="report-note" label={t('Anything to add? (optional)')} hint={t('Only the blood bank reads this.')} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={step.busy}>
          {step.busy ? t('Sending…') : t('Send report')}
        </Button>
        <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
          {t('Cancel')}
        </Button>
      </div>
    </form>
  );
}

function Moderation({ appeal, viewer, onDone }: { appeal: AppealDetail; viewer: AppealViewer; onDone: Done }) {
  const step = useStep(appeal, onDone);
  const [reason, setReason] = useState('');
  const info = viewer.moderation!;

  function remove(event: FormEvent) {
    event.preventDefault();
    if (reason.trim().length < 5) return step.setError(t('Give a short reason, so the person who posted the appeal knows why'));
    void step.run('/remove', { reason: reason.trim() }, t('The appeal was taken down. It is off the board, and the person who posted it can see your reason.'));
  }

  return (
    <Panel title={t('For the blood bank')} id="moderation-title">
      {step.error && <div className="mb-3"><Alert>{step.error}</Alert></div>}
      <Facts
        rows={[
          [t('Posted by'), <bdi>{info.postedByName}</bdi>],
          [t('Contact number'), <bdi className="tabular-nums">{info.contactPhone}</bdi>],
          [t('Posted'), formatDateTime(appeal.postedAt)],
          ...(info.closedAt ? ([[t('Ended'), formatDateTime(info.closedAt)]] as [string, ReactNode][]) : []),
          ...(info.removedBy ? ([[t('Taken down by'), info.removedBy]] as [string, ReactNode][]) : []),
          ...(viewer.removeNote ? ([[t('Reason given'), viewer.removeNote]] as [string, ReactNode][]) : []),
          ...(info.gave && info.gave.recorded + info.gave.waiting + info.gave.disputed > 0
            ? ([[t('Donations'), t('{recorded} on record, {waiting} waiting for the other side, {disputed} the donor denies', { recorded: info.gave.recorded, waiting: info.gave.waiting, disputed: info.gave.disputed })]] as [string, ReactNode][])
            : []),
        ]}
      />
      <h3 className="mt-5 font-semibold text-slate-950">{t('Reports ({n})', { n: info.reports.length })}</h3>
      {info.reports.length === 0 ? (
        <p className="mt-1 text-sm text-slate-700">{t('Nobody has reported this appeal.')}</p>
      ) : (
        <ul className="mt-2 space-y-2 text-sm">
          {info.reports.map((report, index) => (
            <li key={index} className="rounded-lg bg-amber-50 px-3 py-2 text-amber-950">
              <span className="font-semibold">{t(REPORT_REASONS[report.reason] ?? report.reason)}</span>
              {report.note ? `: ${report.note}` : ''} <span className="text-amber-900">({timeAgo(report.at)})</span>
            </li>
          ))}
        </ul>
      )}
      {viewer.can.remove && (
        <CheckControl
          appeal={appeal}
          onChange={async (checked) =>
            onDone(await api<AppealDetail>(`/appeals/${appeal.id}`), checked ? t('The appeal now carries the “Checked by the blood bank” mark.') : t('The mark was taken back.'))
          }
        />
      )}
      {viewer.can.remove && (
        <form onSubmit={remove} className="mt-5 space-y-3 border-t border-slate-200 pt-5" noValidate>
          <Field id="remove-reason" label={t('Reason for taking it down')} hint={t('The person who posted the appeal reads this.')} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          <Button type="submit" variant="secondary" disabled={step.busy}>
            {step.busy ? t('Saving…') : t('Take this appeal down')}
          </Button>
        </form>
      )}
      {viewer.can.restore && (
        <Button variant="secondary" className="mt-5" disabled={step.busy} onClick={() => void step.run('/restore', {}, t('The appeal is back on the board.'))}>
          {t('Put it back on the board')}
        </Button>
      )}
    </Panel>
  );
}

// ------------------------------------------------------------- The page

export function AppealPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const arrived = (useLocation().state ?? {}) as { justPosted?: boolean };
  const { data: appeal, error, put } = useLoad<AppealDetail>(`/appeals/${id}`);
  const [notice, setNotice] = useState(arrived.justPosted ? t('Your appeal is on the board. Pass it on, or ask a matching donor directly.') : '');
  useDocumentTitle(appeal ? t('{group} blood needed in {city}', { group: ltr(appeal.bloodGroup), city: appeal.city }) : t('Blood appeal'));

  const onDone: Done = (next, message) => {
    put(next);
    setNotice(message);
  };
  const back = (
    <Link to="/appeals" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-blue-800 underline">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      {t('All appeals')}
    </Link>
  );

  if (error || !appeal) {
    return (
      <PublicShell page="appeals">
        <Container className="py-12">
          {back}
          {error ? (
            <div className="mt-4 max-w-xl">
              <h1 className="font-display text-3xl font-bold tracking-tight text-slate-950">{t('This appeal is not on the board')}</h1>
              <p className="mt-3 text-slate-700">{error === 'Appeal not found' ? t('It may have been taken down, or the link is not complete.') : error}</p>
            </div>
          ) : (
            <p className="mt-6 text-slate-600">{t('Loading the appeal…')}</p>
          )}
        </Container>
      </PublicShell>
    );
  }

  const viewer = appeal.viewer;
  const open = appeal.state === 'OPEN';
  const when = neededByText(appeal.neededBy, today());
  const nearDay = when === t('today') || when === t('tomorrow') || when === t('yesterday');
  const givers = (BLOOD_GROUPS as readonly string[]).includes(appeal.bloodGroup) ? donorsFor(appeal.bloodGroup as BloodGroup) : [];

  return (
    <PublicShell page="appeals">
      <Container className="py-8 sm:py-10">
        {back}
        <div role="status" className="mt-2">
          {notice && <Alert kind="success">{notice}</Alert>}
        </div>
        {viewer?.isOwner && appeal.state === 'REMOVED' && (
          <div className="mt-3">
            <Alert>{viewer.removeNote ? t('The blood bank took this appeal down: {reason}', { reason: viewer.removeNote }) : t('The blood bank took this appeal down.')}</Alert>
          </div>
        )}

        <div className="mt-4 grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          <div className="space-y-8">
            <header className="flex gap-5 sm:gap-7">
              <GroupDrop group={appeal.bloodGroup} size="lg" faded={!open} />
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2">
                  {open ? <UrgencyChip urgency={appeal.urgency} /> : <AppealStateChip state={appeal.state} />}
                  <span className="text-sm tabular-nums text-slate-600">{appeal.number}</span>
                </p>
                <h1 className="mt-2 text-balance font-display text-3xl font-extrabold leading-tight tracking-tight text-slate-950 sm:text-4xl">
                  {t('{group} blood needed', { group: ltr(appeal.bloodGroup) })}
                </h1>
                <p className="mt-2 text-lg text-slate-800">
                  {t(open && appeal.unitsDonated > 0 ? '{bags} more for a patient in {city}' : '{bags} for a patient in {city}', { bags: bags(open ? appeal.unitsStillNeeded : appeal.unitsNeeded), city: appeal.city })}
                </p>
              </div>
            </header>

            <div className="space-y-5 border-y border-slate-200 py-6">
              <dl className="grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2">
                <div className="relative ps-8">
                  <dt className="text-sm text-slate-600">
                    <Hospital className="absolute start-0 top-0.5 h-5 w-5 text-brand-700" aria-hidden="true" />
                    {t('Where')}
                  </dt>
                  <dd className="font-semibold text-slate-950"><bdi>{appeal.hospitalName}</bdi></dd>
                  <dd className="text-slate-700">{appeal.city}</dd>
                </div>
                <div className="relative ps-8">
                  <dt className="text-sm text-slate-600">
                    <CalendarClock className="absolute start-0 top-0.5 h-5 w-5 text-brand-700" aria-hidden="true" />
                    {t('Needed by')}
                  </dt>
                  <dd className="font-semibold text-slate-950">
                    {formatDate(appeal.neededBy)}
                    {nearDay ? ` (${when})` : ''}
                  </dd>
                  {appeal.reason !== 'OTHER' && <dd className="text-slate-700">{t('For {reason}', { reason: t(REQUEST_REASONS[appeal.reason] ?? appeal.reason).toLowerCase() })}</dd>}
                </div>
              </dl>
              <div>
                <BagsFound appeal={appeal} />
                <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-700">
                  <PostedBy appeal={appeal} />
                  <CheckedBadge appeal={appeal} />
                  <span>{t('Posted {ago}', { ago: timeAgo(appeal.postedAt) })}</span>
                  {open && appeal.donorsOffered > 0 && (
                    <span>
                      {appeal.donorsOffered === 1 ? t('1 donor has offered') : t('{n} donors have offered', { n: appeal.donorsOffered })}
                    </span>
                  )}
                </p>
              </div>
            </div>

            {/* Where everyone in this request is right now. Only for the people in it. */}
            {open && user && viewer && (viewer.isOwner || viewer.offer?.status === 'OFFERED' || user.role === 'BANK_STAFF' || user.role === 'SUPER_ADMIN') && (
              // The live map is still in English (it goes with the ride screens), so it is marked as English and kept left to right.
              <div lang="en" dir="ltr" className="text-start">
                <LivePanel key={`${appeal.id}-${viewer.offer?.status ?? ''}`} appealId={appeal.id} />
              </div>
            )}

            {givers.length > 0 && (
              <div>
                <h2 className="text-lg font-semibold text-slate-950">{t('Who can give')}</h2>
                <p className="mt-1 text-slate-700">{t('Blood of these groups suits {group} patient:', { group: forGroup(appeal.bloodGroup) })}</p>
                <ul className="mt-3 flex flex-wrap gap-2" aria-label={t('Blood groups that suit {group} patient', { group: forGroup(appeal.bloodGroup) })}>
                  {givers.map((group) => (
                    <li key={group}>
                      <BloodBadge group={group} />
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {viewer?.isOwner && (
              <>
                {viewer.contact && (
                  <p className="flex items-start gap-2 text-sm text-slate-700">
                    <Lock className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
                    <span>
                      {rich('Donors who offer are shown: {details}. Nobody else sees this.', {
                        details: (
                          <>
                            <strong className="font-semibold text-slate-900"><bdi>{viewer.contact.name}</bdi></strong>, <bdi className="tabular-nums">{viewer.contact.phone}</bdi>
                            {viewer.contact.note && <>, <bdi>"{viewer.contact.note}"</bdi></>}
                          </>
                        ),
                      })}
                      {viewer.request && (
                        <>
                          {' '}
                          {rich('This appeal is for request {link}.', {
                            link: (
                              <Link to={`/requests/${viewer.request.id}`} className={textLink}>
                                <bdi>{viewer.request.number}</bdi>
                              </Link>
                            ),
                          })}
                        </>
                      )}
                    </span>
                  </p>
                )}
                <Donors appeal={appeal} viewer={viewer} onDone={onDone} />
                {viewer.can.askDonors && <AskDonors appeal={appeal} viewer={viewer} onDone={onDone} />}
                {viewer.can.edit && <ChangeOrClose key={`${appeal.unitsNeeded}-${appeal.urgency}-${appeal.neededBy}`} appeal={appeal} onDone={onDone} />}
              </>
            )}
            {viewer?.moderation && <Moderation appeal={appeal} viewer={viewer} onDone={onDone} />}
          </div>

          <aside className="space-y-6" aria-label={t('What you can do')}>
            {!user || !viewer ? (
              <VisitorPanel appeal={appeal} />
            ) : viewer.isOwner ? (
              <Panel title={t('This is your appeal')} id="offer-title">
                <p className="text-slate-800">
                  {open ? t('It is on the public board. Donors who offer appear on this page.') : t('It is not on the board any more.')}
                </p>
                <ButtonLink to="/appeals/mine" variant="secondary" className="mt-4">
                  {t('My appeals and offers')}
                </ButtonLink>
              </Panel>
            ) : viewer.moderation ? null : (
              <OfferPanel appeal={appeal} viewer={viewer} onDone={onDone} />
            )}
            {open && <ShareAppeal appeal={appeal} />}
            {viewer?.can.report && <Report appeal={appeal} viewer={viewer} onDone={onDone} />}
          </aside>
        </div>
      </Container>
    </PublicShell>
  );
}
