// One blood drive. The same address serves three readers, and the server
// decides what each is told (see app/api/src/routes/drives.ts):
//
//   anyone      where and when it is, and how many places are left. A donor
//               can take a place here, or give it back.
//   the host    also the blood bank's answer, and a way to call the drive off.
//   the bank    also who proposed it and who signed up, with the buttons to
//               approve, decline, mark who came, and close the drive.
//
// The screen shows only the buttons the server says this person may use.
import { t } from '../lib/i18n';
import { ltr } from '../lib/compatibility';
import { reasonText } from '../components/DonorRecord';
import { timeText } from '../lib/visits';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api, errorMessage, ROLE_LABELS } from '../api';
import { useAuth } from '../auth';
import { DriveChip, SignupChip } from '../components/drives';
import { OpenTitle } from '../components/OpenPages';
import { Facts } from '../components/supply';
import { Alert, BloodBadge, Button, buttonClass, Card, Field, Select } from '../components/ui';
import { formatDateTime } from '../lib/format';
import { useLoad } from '../lib/hooks';
import { bankToday, daysUntil, formatDay, inDaysText, ORGANISATION_LABELS, placesText, type DriveView, type SignupStatus } from '../lib/outreach';

/** A box for a short reason with its button, used to decline or cancel. */
function ReasonForm({
  id, label, hint, button, required, busy, onSend,
}: {
  id: string;
  label: string;
  hint?: string;
  button: string;
  required: boolean;
  busy: boolean;
  onSend: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState('');
  function submit(event: FormEvent) {
    event.preventDefault();
    const text = reason.trim();
    if ((required || text) && text.length < 5) {
      setProblem(t('Give a short reason, at least 5 letters'));
      document.getElementById(id)?.focus();
      return;
    }
    setProblem('');
    onSend(text);
  }
  return (
    <form onSubmit={submit} className="space-y-3" noValidate>
      <Field id={id} label={label} hint={hint} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} error={problem} />
      <Button type="submit" variant="secondary" disabled={busy}>
        {button}
      </Button>
    </form>
  );
}

export function DriveDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const location = useLocation();
  const justSent = Boolean((location.state as { justSent?: boolean } | null)?.justSent);
  const { data: drive, error, put } = useLoad<DriveView>(`/drives/${id}`);
  const centres = useLoad<{ centres: { id: string; name: string; city: string }[] }>(drive?.can.approve ? '/drives/options/centres' : null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState(justSent ? t('Your proposal was sent. The blood bank will answer here.') : '');
  // null until the staff member types, so the field starts at the host's number and can still be emptied.
  const [places, setPlaces] = useState<string | null>(null);
  const [centreId, setCentreId] = useState('');
  const [note, setNote] = useState('');
  const [collected, setCollected] = useState('');

  /** Sends one change to the server and shows the drive as it is afterwards. */
  async function act(path: string, done: string, options: { method?: string; body?: unknown } = {}) {
    setBusy(true);
    setProblem('');
    setNotice('');
    try {
      put(await api<DriveView>(`/drives/${id}${path}`, { method: 'POST', ...options }));
      setNotice(done);
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const back = (
    <p className="mb-2 text-sm">
      <Link to="/drives" className="font-medium text-blue-800 underline">
        <span aria-hidden="true" className="rtl:hidden">← </span>
        <span aria-hidden="true" className="ltr:hidden">→ </span>
        {t('Blood drives')}
      </Link>
    </p>
  );
  if (error) {
    return (
      <>
        {back}
        <Alert>{error}</Alert>
      </>
    );
  }
  if (!drive) return <p className="text-slate-600">{t('Loading the drive…')}</p>;

  const days = daysUntil(bankToday(), drive.day);
  const staff = drive.viewer === 'staff';
  const taken = drive.capacity === null ? t('Set when the blood bank approves the drive') : `${t('{n} of {limit} taken', { n: drive.signedUp, limit: drive.capacity })}${drive.open ? `, ${placesText(drive).toLowerCase()}` : ''}`;

  const facts: [string, ReactNode][] = [
    [t('Day'), `${formatDay(drive.day)} (${inDaysText(days)})`],
    [t('Time'), t('{from} to {to}', { from: timeText(drive.startTime), to: timeText(drive.endTime) })],
    [t('Where'), <bdi>{drive.venue}, {drive.city}</bdi>],
    [t('Hosted by'), `${ltr(drive.organisation)} (${t(ORGANISATION_LABELS[drive.organisationType]).toLowerCase()})`],
    ...(drive.centre ? ([[t('PCBB team from'), <bdi>{drive.centre.name}</bdi>]] as [string, ReactNode][]) : []),
    [t('Places'), taken],
  ];
  // What only the host and the blood bank are told.
  const more: [string, ReactNode][] = [
    ...(drive.expectedDonors !== undefined ? ([[t('Donors the host expects'), drive.expectedDonors]] as [string, ReactNode][]) : []),
    ...(drive.createdAt ? ([[t('Proposed'), formatDateTime(drive.createdAt)]] as [string, ReactNode][]) : []),
    ...(drive.proposedBy
      ? ([
          [
            t('Proposed by'),
            <>
              <bdi>{drive.proposedBy.fullName}</bdi> ({t(ROLE_LABELS[drive.proposedBy.role]).toLowerCase()})
              {drive.proposedBy.email && <span className="block font-normal">{drive.proposedBy.email}</span>}
              {drive.proposedBy.phone && <bdi dir="ltr" className="block font-normal">{drive.proposedBy.phone}</bdi>}
            </>,
          ],
        ] as [string, ReactNode][])
      : []),
    ...(drive.notes ? ([[t("Host's notes"), <bdi className="block">{drive.notes}</bdi>]] as [string, ReactNode][]) : []),
    ...(drive.decidedAt ? ([[t('Answered'), drive.decidedBy ? t('{when} by {name}', { when: formatDateTime(drive.decidedAt), name: ltr(drive.decidedBy) }) : formatDateTime(drive.decidedAt)]] as [string, ReactNode][]) : []),
    ...(drive.decisionNote ? ([[drive.status === 'CANCELLED' ? t('Reason') : t("Blood bank's note"), <bdi className="block">{drive.decisionNote}</bdi>]] as [string, ReactNode][]) : []),
    ...(drive.bagsCollected !== null && drive.bagsCollected !== undefined ? ([[t('Bags collected'), drive.bagsCollected]] as [string, ReactNode][]) : []),
  ];

  // ------------------------------------------------ What a donor can do here
  let donorPart: ReactNode = null;
  if (!staff) {
    const mine = drive.mySignup;
    if (drive.status === 'CANCELLED') {
      donorPart = <Alert kind="info">{mine ? t('This drive was cancelled, so your place is no longer needed. Other drives are on the list.') : t('This drive was cancelled. Other drives are on the list.')}</Alert>;
    } else if (drive.status === 'COMPLETED') {
      donorPart = (
        <p className="text-slate-800">
          {mine?.status === 'ATTENDED' ? t('You gave blood at this drive. Thank you.') : t('This drive has taken place.')}
        </p>
      );
    } else if (drive.status === 'APPROVED') {
      if (mine?.status === 'SIGNED_UP') {
        donorPart = (
          <div className="space-y-3">
            <Alert kind="success">
              <strong className="font-semibold">{t('You have a place at this drive.')}</strong>{' '}
              {t('Bring your CNIC card, and eat and drink water before you come.')}
            </Alert>
            {drive.can.cancelSignup && (
              <Button variant="secondary" disabled={busy} onClick={() => act('/signup', t('Your place was given back.'), { method: 'DELETE' })}>
                {t('Give my place back')}
              </Button>
            )}
          </div>
        );
      } else if (mine) {
        donorPart = <p className="text-slate-800">{mine.status === 'ATTENDED' ? t('You gave blood at this drive. Thank you.') : t('You had a place at this drive and were not marked as having come.')}</p>;
      } else if (!user) {
        donorPart = (
          <div className="space-y-3">
            <p className="text-slate-800">{drive.open ? t('Sign in with your donor account to take a place.') : t('Every place has been taken.')}</p>
            {drive.open && (
              <div className="flex flex-wrap gap-2">
                <Link to="/login" state={{ from: location.pathname }} className={buttonClass('primary')}>
                  {t('Sign in to take a place')}
                </Link>
                <Link to="/register" className={buttonClass('secondary')}>
                  {t('Create account')}
                </Link>
              </div>
            )}
          </div>
        );
      } else if (drive.can.signUp) {
        donorPart = (
          <div className="space-y-3">
            <p className="text-slate-800">{t('Your record says you may give blood on this day.')}</p>
            <Button disabled={busy} onClick={() => act('/signup', t('You have a place.'))}>
              {t('Take a place')}
            </Button>
          </div>
        );
      } else if (!drive.open) {
        donorPart = <p className="text-slate-800">{drive.placesLeft === 0 ? t('Every place has been taken.') : t('Sign-up for this drive has closed.')}</p>;
      } else if (drive.eligibility === null) {
        donorPart = <p className="text-slate-800">{t('Only a registered donor can take a place, and this account has no donor record.')}</p>;
      } else if (!drive.eligibility.eligible) {
        donorPart = <Alert kind="info">{t('You cannot give blood on the day of this drive.')} {reasonText(drive.eligibility.reason ?? '')}</Alert>;
      }
    }
  }

  // ------------------------------------------------- What its host is told
  const hostWords: Record<DriveView['status'], string> = {
    PROPOSED: t('Your proposal is with the blood bank. The answer will appear here.'),
    APPROVED: t('Approved with {n} places. The drive is on the public list, and donors can sign up.', { n: drive.capacity ?? 0 }),
    DECLINED: t('The blood bank could not approve this drive. Its note says why.'),
    CANCELLED: t('This drive was cancelled.'),
    COMPLETED:
      drive.bagsCollected !== null && drive.bagsCollected !== undefined
        ? t('This drive took place, and {n} bags were collected. Thank you for hosting it.', { n: drive.bagsCollected })
        : t('This drive took place. Thank you for hosting it.'),
  };

  const centreOptions = centres.data?.centres ?? (drive.centre ? [drive.centre] : []);

  return (
    <>
      {back}
      <OpenTitle title={drive.organisation} tabTitle={t('Blood drive')} intro={t('Blood drive {number}', { number: ltr(drive.number) })}>
        <DriveChip drive={drive} />
      </OpenTitle>

      <div className="mb-4 space-y-3" aria-live="polite">
        {notice && <Alert kind="success">{notice}</Alert>}
        {problem && <Alert>{problem}</Alert>}
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-6">
          <Card title={t('About this drive')}>
            <Facts rows={facts} />
            {more.length > 0 && (
              <div className="mt-4 border-t border-slate-200 pt-4">
                <Facts rows={more} />
              </div>
            )}
          </Card>

          {drive.signups && (
            <Card title={t('Donors signed up ({n})', { n: drive.signups.filter((signup) => signup.status !== 'CANCELLED').length })}>
              {drive.signups.length === 0 ? (
                <p className="text-slate-700">{t('Nobody has signed up yet.')}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-start text-sm">
                    <thead className="text-slate-700">
                      <tr className="border-b border-slate-200">
                        <th scope="col" className="py-2 pe-4">{t('Donor')}</th>
                        <th scope="col" className="py-2 pe-4">{t('Blood')}</th>
                        <th scope="col" className="py-2 pe-4">{t('Signed up')}</th>
                        <th scope="col" className="py-2 pe-4">{t('Status')}</th>
                        {drive.can.markAttendance && <th scope="col" className="py-2">{t('Mark')}</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {drive.signups.map((signup) => {
                        const mark = (status: SignupStatus, label: string) => (
                          <button
                            type="button"
                            aria-pressed={signup.status === status}
                            disabled={busy || signup.status === 'CANCELLED'}
                            onClick={() => act(`/signups/${signup.id}`, `${signup.donor.fullName}: ${label.toLowerCase()}.`, { body: { status: signup.status === status ? 'SIGNED_UP' : status } })}
                            className={`min-h-9 rounded-lg border px-3 text-sm font-semibold disabled:opacity-50 ${
                              signup.status === status ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                            }`}
                          >
                            {label}
                          </button>
                        );
                        return (
                          <tr key={signup.id} className="border-b border-slate-100 align-middle">
                            <td className="py-2 pe-4">
                              <Link to={`/donors/${signup.donor.id}`} className="font-medium text-blue-800 underline">
                                {signup.donor.fullName}
                              </Link>
                            </td>
                            <td className="py-2 pe-4"><BloodBadge group={signup.donor.bloodGroup} /></td>
                            <td className="whitespace-nowrap py-2 pe-4">{formatDateTime(signup.signedUpAt)}</td>
                            <td className="py-2 pe-4"><SignupChip status={signup.status} /></td>
                            {drive.can.markAttendance && (
                              <td className="py-2">
                                <span className="flex gap-1.5">
                                  {mark('ATTENDED', t('Came'))}
                                  {mark('NO_SHOW', t('Did not come'))}
                                </span>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}
        </div>

        <div className="space-y-6">
          {donorPart && <Card title={t('Take a place')}>{donorPart}</Card>}

          {drive.isHost && (
            <Card title={t('Your drive')}>
              <p className="text-slate-800">{hostWords[drive.status]}</p>
              {drive.can.cancel && !staff && (
                <div className="mt-4 border-t border-slate-200 pt-4">
                  <ReasonForm
                    id="cancel-reason"
                    label={drive.status === 'APPROVED' ? t('Why is the drive called off?') : t('Why is the drive called off? (optional)')}
                    hint={drive.status === 'APPROVED' ? t('The blood bank will see this. Donors are told that the drive was cancelled.') : undefined}
                    button={t('Cancel this drive')}
                    required={drive.status === 'APPROVED'}
                    busy={busy}
                    onSend={(reason) => act('/cancel', t('The drive was cancelled.'), { body: reason ? { reason } : {} })}
                  />
                </div>
              )}
            </Card>
          )}

          {drive.can.approve && (
            <Card title={t('Approve this drive')}>
              <form
                className="space-y-4"
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  const capacity = Number(places ?? drive.expectedDonors);
                  if (!Number.isInteger(capacity) || capacity < 5 || capacity > 500) {
                    setProblem(t('Enter a whole number of places from 5 to 500'));
                    document.getElementById('places')?.focus();
                    return;
                  }
                  void act('/approve', t('The drive is approved and on the public list.'), { body: { capacity, centreId: centreId || drive.centre?.id, note: note.trim() || null } });
                }}
              >
                <Field
                  id="places"
                  label={t('Places for donors')}
                  hint={t('As many as the team can take that day. The host expects {n} donors.', { n: drive.expectedDonors ?? 0 })}
                  type="number"
                  inputMode="numeric"
                  min={5}
                  max={500}
                  value={places ?? String(drive.expectedDonors ?? '')}
                  onChange={(event) => setPlaces(event.target.value)}
                />
                <Select id="team" label={t('Centre that sends the team')} value={centreId || drive.centre?.id || ''} onChange={(event) => setCentreId(event.target.value)}>
                  {centreOptions.map((centre) => (
                    <option key={centre.id} value={centre.id}>
                      {centre.name}
                    </option>
                  ))}
                </Select>
                <Field id="approve-note" label={t('Note for the host (optional)')} maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} />
                <Button type="submit" disabled={busy}>
                  {t('Approve the drive')}
                </Button>
              </form>
            </Card>
          )}

          {drive.can.decline && (
            <Card title={t('Decline this drive')}>
              <ReasonForm
                id="decline-reason"
                label={t('Why can it not go ahead?')}
                hint={t('The host will see this, so say what they can do next.')}
                button={t('Decline the drive')}
                required
                busy={busy}
                onSend={(reason) => act('/decline', t('The drive was declined.'), { body: { reason } })}
              />
            </Card>
          )}

          {drive.can.complete && (
            <Card title={t('Close this drive')}>
              <form
                className="space-y-4"
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  const bagsCollected = Number(collected);
                  if (collected.trim() === '' || !Number.isInteger(bagsCollected) || bagsCollected < 0 || bagsCollected > 500) {
                    setProblem(t('Enter how many bags were collected, as a whole number'));
                    document.getElementById('collected')?.focus();
                    return;
                  }
                  void act('/complete', t('The drive is closed.'), { body: { bagsCollected } });
                }}
              >
                <p className="text-sm text-slate-700">{t('Mark who came first. Anyone still marked “has a place” when the drive is closed counts as not having come.')}</p>
                <Field id="collected" label={t('Bags collected')} type="number" inputMode="numeric" min={0} max={500} value={collected} onChange={(event) => setCollected(event.target.value)} />
                <Button type="submit" disabled={busy}>
                  {t('Close the drive')}
                </Button>
              </form>
            </Card>
          )}

          {drive.can.cancel && staff && (
            <Card title={t('Cancel this drive')}>
              <ReasonForm
                id="cancel-reason"
                label={drive.status === 'APPROVED' ? t('Why is the drive called off?') : t('Why is the drive called off? (optional)')}
                hint={drive.status === 'APPROVED' ? t('The host will see this. Donors are told that the drive was cancelled.') : undefined}
                button={t('Cancel the drive')}
                required={drive.status === 'APPROVED'}
                busy={busy}
                onSend={(reason) => act('/cancel', t('The drive was cancelled.'), { body: reason ? { reason } : {} })}
              />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
