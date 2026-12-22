// One hospital request: where it is on its way, what was asked, which bags
// were chosen, and the buttons for whatever this person may do next.
//
// Which buttons appear is decided by the server (`request.can`), so the
// screen never offers a step that would be refused.
import { msg, rich, t } from '../lib/i18n';
import { ltr } from '../lib/compatibility';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { Check } from 'lucide-react';
import { api, errorMessage, REQUEST_REASONS, ROLE_LABELS, type RequestDetail as Request, type RequestEvent } from '../api';
import { RequestAlerts } from '../components/matching';
import { FeeCard } from '../components/payments';
import { Facts, RequestChip, UnitChip, UrgencyChip } from '../components/supply';
import { Alert, BloodBadge, Button, ButtonLink, Card, Field, PageTitle } from '../components/ui';
import { bags, formatDate, formatDateTime } from '../lib/format';
import { useLoad } from '../lib/hooks';

type Done = (request: Request, message: string) => void;

// ------------------------------------------------------------ Progress line

const STEPS: { kind: RequestEvent['kind']; label: string; waiting: string }[] = [
  { kind: 'SUBMITTED', label: 'Asked', waiting: '' },
  { kind: 'APPROVED', label: 'Approved', waiting: 'Waiting for the blood bank to decide' },
  { kind: 'DISPATCHED', label: 'On its way', waiting: 'The blood bank is preparing the bags' },
  { kind: 'DELIVERED', label: 'Delivered', waiting: 'Waiting for the hospital to confirm it arrived' },
];

/** Asked, approved, on its way, delivered: which are done, and which one is next. */
function Progress({ request }: { request: Request }) {
  // An approval that was taken back no longer counts, so only steps since then are "done".
  const lastRelease = request.events.map((e) => e.kind).lastIndexOf('RELEASED');
  const current = request.events.filter((event, index) => event.kind === 'SUBMITTED' || index > lastRelease);
  const done = (kind: RequestEvent['kind']) => current.find((event) => event.kind === kind);
  const stopped = request.status === 'REJECTED' || request.status === 'CANCELLED';
  const next = stopped ? -1 : STEPS.findIndex((step) => !done(step.kind));

  return (
    <ol className="grid gap-4 sm:grid-cols-4" aria-label={t('Progress of this request')}>
      {STEPS.map((step, index) => {
        const event = done(step.kind);
        const isNext = index === next;
        return (
          <li key={step.kind} aria-current={isNext ? 'step' : undefined} className="flex gap-3 sm:block">
            <div className="flex items-center gap-3" aria-hidden="true">
              <span
                className={`grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 text-sm font-bold ${
                  event ? 'border-green-700 bg-green-700 text-white' : isNext ? 'border-brand-700 bg-white text-brand-700' : 'border-slate-300 bg-white text-slate-500'
                }`}
              >
                {event ? <Check className="h-5 w-5" strokeWidth={3} /> : index + 1}
              </span>
              {index < STEPS.length - 1 && <span className={`hidden h-0.5 flex-1 rounded-full sm:block ${event ? 'bg-green-700' : 'bg-slate-200'}`} />}
            </div>
            <div className="sm:mt-2">
              <p className={`font-semibold ${event || isNext ? 'text-slate-900' : 'text-slate-500'}`}>
                {t(step.label)}
                <span className="sr-only"> {event ? t('(done)') : isNext ? t('(next)') : t('(not yet)')}</span>
              </p>
              <p className="text-sm text-slate-600">{event ? formatDateTime(event.at) : isNext && step.waiting ? t(step.waiting) : ''}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// ------------------------------------------------- Blood bank: the decision

function Decide({ request, onDone }: { request: Request; onDone: Done }) {
  const stock = request.stock;
  const same = stock?.sameGroup ?? 0;
  // Starts at what the hospital asked for. If stock is short the form says so, and the worker decides what to send.
  const [units, setUnits] = useState(String(request.unitsRequested));
  const [allowCompatible, setAllowCompatible] = useState(false);
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const wanted = Number(units);
  const reachable = same + (allowCompatible ? (stock?.compatible ?? 0) : 0);

  async function send(path: string, body: object, message: string) {
    setError('');
    setBusy(true);
    try {
      onDone(await api<Request>(`/requests/${request.id}/${path}`, { method: 'POST', body }), message);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function approve(event: FormEvent) {
    event.preventDefault();
    if (!Number.isInteger(wanted) || wanted < 1 || wanted > request.unitsRequested) {
      return setError(t('Enter a whole number of bags from 1 to {n}', { n: request.unitsRequested }));
    }
    void send('approve', { units: wanted, allowCompatible, note: note.trim() || null }, t('Approved. {bags} reserved for this request.', { bags: bags(wanted) }));
  }

  function reject(event: FormEvent) {
    event.preventDefault();
    if (reason.trim().length < 5) return setError(t('Give a short reason, so the hospital knows what to do next'));
    void send('reject', { reason: reason.trim() }, t('The request was not approved. The hospital can see your reason.'));
  }

  return (
    <Card title={t('Your decision')}>
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {stock && (
        <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
          <p>
            {rich('In stock for this patient, and in date on {date}: {own}', {
              date: formatDate(request.neededBy),
              own: <strong>{t('{bags} of {group}', { bags: bags(same), group: ltr(request.bloodGroup) })}</strong>,
            })}
            {stock.compatible > 0
              ? t(', and {bags} of other safe groups ({list}).', {
                  bags: bags(stock.compatible),
                  list: ltr(stock.compatibleGroups.map((g) => `${g.bloodGroup}: ${g.available}`).join(', ')),
                })
              : t(', and none of another safe group.')}
          </p>
        </div>
      )}

      {!rejecting ? (
        <form onSubmit={approve} className="space-y-4" noValidate>
          <Field
            id="approve-units"
            label={t('Bags to send')}
            hint={t('The hospital asked for {n}. You can send fewer.', { n: request.unitsRequested })}
            type="number"
            inputMode="numeric"
            min={1}
            max={request.unitsRequested}
            value={units}
            onChange={(e) => setUnits(e.target.value)}
          />
          {stock && stock.compatible > 0 && (
            <label className="flex min-h-11 items-start gap-3 text-sm">
              <input type="checkbox" className="mt-0.5 h-5 w-5" checked={allowCompatible} onChange={(e) => setAllowCompatible(e.target.checked)} />
              <span>
                <span className="font-medium">{t('Use other safe groups if {group} runs short', { group: ltr(request.bloodGroup) })}</span>
                <span className="block text-slate-600">{t('{group} bags are always taken first. O negative is taken last.', { group: ltr(request.bloodGroup) })}</span>
              </span>
            </label>
          )}
          <div role="status">
            {stock && wanted > reachable && (
              <Alert kind="info">
                {reachable === 0 ? t('There is nothing in stock to send') : t('Only {bags} can be sent', { bags: bags(reachable) })}
                {!allowCompatible && stock.compatible > 0 ? t(' unless other safe groups are used.') : t('.')}
              </Alert>
            )}
          </div>
          <Field id="approve-note" label={t('Note for the hospital (optional)')} hint={t('For example when the bags can be collected.')} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={busy}>
              {busy ? t('Reserving…') : t('Approve and reserve the bags')}
            </Button>
            <Button type="button" variant="secondary" onClick={() => { setRejecting(true); setError(''); }}>
              {t('Do not approve…')}
            </Button>
          </div>
          <p className="text-sm text-slate-600">{t('The bags closest to their expiry date are reserved first.')}</p>
        </form>
      ) : (
        <form onSubmit={reject} className="space-y-4" noValidate>
          <Field
            id="reject-reason"
            label={t('Why is the request not approved?')}
            hint={t('The hospital reads this, so say what they should do next.')}
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={busy}>
              {busy ? t('Saving…') : t('Do not approve this request')}
            </Button>
            <Button type="button" variant="secondary" onClick={() => { setRejecting(false); setError(''); }}>
              {t('Back')}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

// ------------------------------------- One step with an optional or needed note

function Step({
  title, text, button, busyText, path, request, onDone, message, noteLabel, noteKey = 'note', noteNeeded = false, secondary = false, confirm,
}: {
  title: string;
  text: ReactNode;
  button: string;
  busyText: string;
  path: string;
  request: Request;
  onDone: Done;
  message: string;
  noteLabel?: string;
  noteKey?: 'note' | 'reason';
  noteNeeded?: boolean;
  secondary?: boolean;
  /** When given, the button asks this question first. For steps that cannot be undone. */
  confirm?: string;
}) {
  const [note, setNote] = useState('');
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const id = `${path}-note`;

  async function go() {
    setError('');
    setBusy(true);
    try {
      const body = noteLabel ? { [noteKey]: note.trim() || null } : {};
      onDone(await api<Request>(`/requests/${request.id}/${path}`, { method: 'POST', body }), message);
    } catch (e) {
      setError(errorMessage(e));
      setAsking(false);
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (noteNeeded && note.trim().length < 5) return setError(t('Give a short reason, so the other side knows what happened'));
    if (confirm && !asking) return setAsking(true);
    void go();
  }

  return (
    <Card title={title}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert>{error}</Alert>}
        <div className="text-sm text-slate-700">{text}</div>
        {noteLabel && <Field id={id} label={noteLabel} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />}
        {asking ? (
          <div className="rounded-lg border border-slate-300 bg-slate-50 p-4 text-sm">
            <p className="font-medium">{confirm}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="submit" disabled={busy}>
                {busy ? busyText : t('Yes, {action}', { action: `${button.charAt(0).toLowerCase()}${button.slice(1)}` })}
              </Button>
              <Button type="button" variant="secondary" onClick={() => setAsking(false)}>
                {t('No, go back')}
              </Button>
            </div>
          </div>
        ) : (
          <Button type="submit" variant={secondary ? 'secondary' : 'primary'} disabled={busy}>
            {busy ? busyText : button}
          </Button>
        )}
      </form>
    </Card>
  );
}

// ------------------------------------------------------------------ History

const EVENT_WORDS: Record<RequestEvent['kind'], string> = {
  SUBMITTED: msg('Request sent'),
  APPROVED: msg('Approved'),
  RELEASED: msg('Approval taken back'),
  REJECTED: msg('Not approved'),
  CANCELLED: msg('Cancelled by the hospital'),
  DISPATCHED: msg('Sent out'),
  DELIVERED: msg('Delivery confirmed'),
};

function History({ events }: { events: RequestEvent[] }) {
  return (
    <ol className="space-y-3 text-sm">
      {events.map((event, index) => (
        <li key={index} className="border-s-2 border-slate-200 ps-3">
          <p className="font-medium">{t(EVENT_WORDS[event.kind])}</p>
          <p className="text-slate-600">
            {formatDateTime(event.at)}
            {event.by ? <>{t(', ')}<bdi>{event.by}</bdi></> : ''}
            {event.byRole ? ` (${t(ROLE_LABELS[event.byRole])})` : ''}
          </p>
          {event.note && <p className="mt-0.5 text-slate-800"><bdi className="block">{event.note}</bdi></p>}
        </li>
      ))}
    </ol>
  );
}

// ------------------------------------------------------------------ The page

export function RequestDetail() {
  const { id } = useParams();
  const location = useLocation();
  const { data: request, error, put } = useLoad<Request>(`/requests/${id}`);
  const [message, setMessage] = useState((location.state as { justSent?: boolean } | null)?.justSent ? t('Request sent. The blood bank has it now.') : '');

  if (error) {
    return (
      <>
        <Alert>{error}</Alert>
        <p className="mt-4">
          <Link to="/requests" className="font-medium text-blue-800 underline">
            {t('Back to blood requests')}
          </Link>
        </p>
      </>
    );
  }
  if (!request) return <p className="text-slate-600">{t('Loading…')}</p>;

  const onDone: Done = (next, text) => {
    put(next);
    setMessage(text);
    window.scrollTo({ top: 0 });
  };
  const otherGroup = request.units.filter((unit) => unit.bloodGroup !== request.bloodGroup).length;

  return (
    <>
      <p className="mb-2 text-sm">
        <Link to="/requests" className="font-medium text-blue-800 underline">
          <span aria-hidden="true" className="rtl:hidden">← </span>
          <span aria-hidden="true" className="ltr:hidden">→ </span>
          {t('Blood requests')}
        </Link>
      </p>
      <PageTitle title={t('Request {number}', { number: ltr(request.number) })} tabTitle={t('Blood request')}>
        <span className="flex flex-wrap gap-2">
          <UrgencyChip urgency={request.urgency} />
          <RequestChip status={request.status} />
        </span>
      </PageTitle>

      <div className="space-y-6">
        <div role="status">{message && <Alert kind="success">{message}</Alert>}</div>

        {request.status === 'REJECTED' && (
          <Alert>
            <strong>{t('The blood bank did not approve this request.')}</strong> <bdi>{request.decisionNote}</bdi>
          </Alert>
        )}
        {request.status === 'CANCELLED' && <Alert kind="info">{t('The hospital cancelled this request. Any bags that were set aside went back into stock.')}</Alert>}

        <Card>
          <Progress request={request} />
          {request.status === 'APPROVED' && request.decisionNote && (
            <p className="mt-4 text-sm text-slate-700">
              <strong>{t('Note from the blood bank:')}</strong> <bdi>{request.decisionNote}</bdi>
            </p>
          )}
        </Card>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="space-y-6">
            {request.can.approve && <Decide request={request} onDone={onDone} />}

            {request.can.dispatch && (
              <Step
                title={t('Hand the bags over')}
                text={
                  <>
                    {rich(
                      request.units.length === 1
                        ? 'Check the bag number below against its label, pack it in the cold box, then record that it has left for {hospital}.'
                        : 'Check each bag number below against its label, pack them in the cold box, then record that they have left for {hospital}.',
                      { hospital: <bdi>{request.hospital}</bdi> },
                    )}
                  </>
                }
                button={t('Record {bags} as sent', { bags: bags(request.units.length) })}
                busyText={t('Saving…')}
                path="dispatch"
                request={request}
                onDone={onDone}
                message={t('Sent. {hospital} will confirm when the blood arrives.', { hospital: request.hospital })}
              />
            )}

            {request.can.deliver && (
              <Step
                title={t('Has the blood arrived?')}
                text={<>{t('Check the bag numbers below against the labels, then confirm. This closes the request.')}</>}
                noteLabel={t('Note (optional)')}
                button={t('Confirm delivery')}
                busyText={t('Saving…')}
                path="deliver"
                request={request}
                onDone={onDone}
                message={t('Delivery confirmed. This request is complete.')}
              />
            )}

            {request.fee && <FeeCard requestId={request.id} fee={request.fee} canPay={request.can.pay === true} />}

            {request.units.length > 0 && (
              <Card title={`Bags for this request (${request.units.length})`}>
                {otherGroup > 0 && (
                  <p className="mb-3 text-sm text-slate-700">
                    {otherGroup === 1 ? t('{bags} is of another group that is safe for a {group} patient.', { bags: bags(otherGroup), group: ltr(request.bloodGroup) }) : t('{bags} are of another group that is safe for a {group} patient.', { bags: bags(otherGroup), group: ltr(request.bloodGroup) })}
                  </p>
                )}
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-start text-sm">
                    <thead className="bg-slate-100 text-slate-700">
                      <tr>
                        <th scope="col" className="px-4 py-2">{t('Bag number')}</th>
                        <th scope="col" className="px-4 py-2">{t('Group')}</th>
                        <th scope="col" className="px-4 py-2">{t('Use by')}</th>
                        <th scope="col" className="px-4 py-2">{t('State')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {request.units.map((unit) => (
                        <tr key={unit.bagNumber} className="border-t border-slate-200">
                          <td className="whitespace-nowrap px-4 py-2 font-medium tabular-nums">
                            {unit.id ? (
                              <Link to={`/stock/${unit.id}`} className="text-blue-800 underline">
                                {unit.bagNumber}
                              </Link>
                            ) : (
                              unit.bagNumber
                            )}
                          </td>
                          <td className="px-4 py-2"><BloodBadge group={unit.bloodGroup} /></td>
                          <td className="whitespace-nowrap px-4 py-2">{formatDate(unit.expiresOn)}</td>
                          <td className="px-4 py-2"><UnitChip unit={{ status: unit.status, expired: false }} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}

            <Card title={t('What was asked')}>
              <Facts
                rows={[
                  [t('Hospital'), <bdi>{`${request.hospital}, ${request.hospitalCity}`}</bdi>],
                  [t('Patient number'), <bdi dir="ltr" className="tabular-nums">{request.patientRef}</bdi>],
                  [t('Blood group'), <BloodBadge group={request.bloodGroup} />],
                  [t('Bags asked for'), request.unitsRequested],
                  ...(request.unitsApproved !== null ? ([[t('Bags approved'), request.unitsApproved]] as [string, ReactNode][]) : []),
                  [t('Needed for'), t(REQUEST_REASONS[request.reason] ?? request.reason)],
                  [t('Needed by'), formatDate(request.neededBy)],
                  ...(request.ward ? ([[t('Deliver to'), <bdi>{request.ward}</bdi>]] as [string, ReactNode][]) : []),
                  ...(request.notes ? ([[t('Notes'), <bdi className="block">{request.notes}</bdi>]] as [string, ReactNode][]) : []),
                  [t('Asked by'), <bdi>{request.requestedBy}</bdi>],
                ]}
              />
            </Card>
          </div>

          <div className="space-y-6">
            {/* Donors asked to come in for this request. Asked again when the request changes state. */}
            <RequestAlerts key={request.status} request={request} />

            <Card title={t('History')}>
              <History events={request.events} />
            </Card>

            {request.can.release && (
              <Step
                title={t('Take the approval back')}
                text={t('The reserved bags return to stock and the request waits for a new decision. Use this for a wrong click, a damaged bag, or a bag that ran out of date.')}
                noteLabel={t('Reason')}
                noteKey="reason"
                noteNeeded
                secondary
                button={t('Take the approval back')}
                busyText={t('Saving…')}
                path="release"
                request={request}
                onDone={onDone}
                message={t('The approval was taken back. The bags are in stock again.')}
              />
            )}

            {(request.appeal || request.can.appeal) && (
              <Card title={t('Ask the public for donors')}>
                {request.appeal ? (
                  <p className="text-sm text-slate-700">
                    {rich('This request has a public appeal: {link}. Donors who offer appear there.', {
                      link: (
                        <Link to={`/appeals/${request.appeal.id}`} className="font-medium text-blue-800 underline">
                          <bdi dir="ltr">{request.appeal.number}</bdi>
                        </Link>
                      ),
                    })}
                  </p>
                ) : (
                  <>
                    <p className="text-sm text-slate-700">
                      {t('If the blood bank is short of {group}, post a public appeal. It shows the blood group, your hospital and the date, and nothing about the patient.', { group: ltr(request.bloodGroup) })}
                    </p>
                    <p className="mt-3">
                      <ButtonLink to={`/appeals/new?request=${request.id}`} variant="secondary">
                        {t('Post a public appeal')}
                      </ButtonLink>
                    </p>
                  </>
                )}
              </Card>
            )}

            {request.can.cancel && (
              <Step
                title={t('No longer needed?')}
                text={
                  request.status === 'APPROVED'
                    ? t('Cancelling frees the reserved bags for another patient.')
                    : t('Cancel the request if the blood is not needed after all.')
                }
                noteLabel={t('Reason (optional)')}
                secondary
                confirm={t('Cancel request {number}? This cannot be undone.', { number: ltr(request.number) })}
                button={t('Cancel this request')}
                busyText={t('Cancelling…')}
                path="cancel"
                request={request}
                onDone={onDone}
                message={t('The request was cancelled.')}
              />
            )}
          </div>
        </div>
      </div>
    </>
  );
}
