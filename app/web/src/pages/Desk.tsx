// The donation desk: scan a donor's card, see who it is, and check them in.
//
// Two ways to read a card, because desks differ: the camera of the laptop,
// tablet or phone, or a handheld scanner, which simply types the code into
// the box and presses Enter. If neither works, the donor is found by CNIC
// under "Donors", as before.
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage, type ScanResult, type Visit } from '../api';
import { CardScanner } from '../components/CardScanner';
import { EligibilityNote } from '../components/DonorRecord';
import { Facts } from '../components/supply';
import { Alert, BloodBadge, Button, ButtonLink, Card, Field, PageTitle } from '../components/ui';
import { VisitChip } from '../components/visits';
import { clockText, dayLong, timeText } from '../lib/visits';

const LOOKS_LIKE_A_CARD = /^\s*PCBB1\./i;

function VisitToday({ visit, code, donorId, onChange }: { visit: Visit | null; code: string; donorId: string; onChange: (visit: Visit) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function checkIn() {
    if (!visit) return;
    setBusy(true);
    setError('');
    try {
      // The code goes along, so the server can record that the card was shown.
      onChange(await api<Visit>(`/appointments/${visit.id}/arrive`, { method: 'POST', body: { code } }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (!visit) {
    return (
      <div>
        <p className="font-semibold">No visit booked.</p>
        <p className="mt-1 text-sm text-slate-700">A donor without a booking can still give blood today if a chair is free. Record the donation on their record.</p>
        <div className="mt-3 flex flex-wrap gap-3">
          <ButtonLink to={`/donors/${donorId}`}>Open the donor record</ButtonLink>
          <ButtonLink to={`/appointments/new?donor=${donorId}`} variant="secondary">
            Book a visit
          </ButtonLink>
        </div>
      </div>
    );
  }
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <p className="font-semibold">
          {dayLong(visit.day)}, {timeText(visit.slot)}
        </p>
        <VisitChip status={visit.status} />
      </div>
      <p className="mt-1 text-sm text-slate-700">
        {visit.centre.name}, appointment <span className="tabular-nums">{visit.number}</span>
      </p>
      {error && (
        <div className="mt-3">
          <Alert>{error}</Alert>
        </div>
      )}
      <div className="mt-3" role="status">
        {visit.status === 'ARRIVED' && (
          <Alert kind="success">
            Checked in{visit.arrivedAt ? ` at ${clockText(visit.arrivedAt)}` : ''}
            {visit.checkedInWith === 'CARD' ? ', by card' : ''}. Next: record the donation on the donor record.
          </Alert>
        )}
      </div>
      <div className="mt-3 flex flex-wrap gap-3">
        {visit.can.arrive && (
          <Button type="button" onClick={checkIn} disabled={busy}>
            {busy ? 'Checking in…' : 'Check in'}
          </Button>
        )}
        <ButtonLink to={`/donors/${donorId}`} variant={visit.can.arrive ? 'secondary' : 'primary'}>
          Open the donor record
        </ButtonLink>
      </div>
      {visit.status === 'BOOKED' && !visit.can.arrive && <p className="mt-3 text-sm text-slate-700">This visit is on another day. It can be checked in on that day.</p>}
    </div>
  );
}

export function Desk() {
  const [typed, setTyped] = useState('');
  const [found, setFound] = useState<{ code: string; result: ScanResult } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // The box a handheld scanner types into.
  const focusBox = () => document.getElementById('code')?.focus();

  async function lookUp(code: string) {
    setBusy(true);
    setError('');
    try {
      const result = await api<ScanResult>('/card/scan', { method: 'POST', body: { code: code.trim() } });
      setFound({ code: code.trim(), result });
      setTyped('');
    } catch (e) {
      setFound(null);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  /** Called for every QR code the camera sees. Other QR codes are named as such, and the camera keeps looking. */
  function fromCamera(text: string): boolean {
    if (!LOOKS_LIKE_A_CARD.test(text)) {
      setError('The camera sees a QR code, but it is not a PCBB donor card. Ask the donor to open "My card" in PCBB.');
      return false;
    }
    void lookUp(text);
    return true;
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!typed.trim()) {
      setError('Scan a card, or type its code into the box');
      focusBox();
      return;
    }
    void lookUp(typed);
  }

  function next() {
    setFound(null);
    setError('');
    setTyped('');
    // Ready for a handheld scanner straight away.
    window.setTimeout(focusBox, 0);
  }

  const donor = found?.result.donor;
  return (
    <>
      <p className="mb-2 text-sm">
        <Link to="/appointments" className="font-medium text-blue-800 underline">
          ← Appointments
        </Link>
      </p>
      <PageTitle title="Donation desk" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title="Scan a donor card">
          {!found && <CardScanner onRead={fromCamera} />}
          <form onSubmit={submit} noValidate className="mt-5 space-y-3">
            <Field
              id="code"
              label="Card code"
              hint="A handheld scanner types the code here by itself. Click in the box first, then scan."
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
            <Button type="submit" variant="secondary" disabled={busy}>
              {busy ? 'Looking up…' : 'Look up this card'}
            </Button>
          </form>
          <p className="mt-4 text-sm text-slate-600">
            No card? Find the donor by CNIC under{' '}
            <Link to="/donors" className="font-medium text-blue-800 underline">
              Donors
            </Link>
            . The camera picture stays on this device.
          </p>
        </Card>

        <div className="space-y-4" aria-live="polite">
          {error && <Alert>{error}</Alert>}
          {!found && !error && (
            <Card title="Who is at the desk?">
              <p className="text-slate-700">The donor's record and today's visit appear here after a scan.</p>
            </Card>
          )}
          {found && donor && (
            <>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display text-2xl font-bold">{donor.fullName}</h2>
                    <p className="mt-1 text-sm text-slate-700">
                      {found.result.level ?? 'Donor'}, {found.result.donations} {found.result.donations === 1 ? 'donation' : 'donations'} so far
                    </p>
                  </div>
                  <BloodBadge group={donor.bloodGroup} />
                </div>
                <div className="mt-4">
                  <Facts
                    rows={[
                      ['CNIC', <span className="tabular-nums">{donor.cnic}</span>],
                      ['Mobile', <span className="tabular-nums">{donor.phone}</span>],
                      ['City', donor.city],
                    ]}
                  />
                </div>
                <p className="mt-3 text-sm text-slate-600">Check that this is the person in front of you: compare the name and these digits with their CNIC card.</p>
                <div className="mt-4">
                  <EligibilityNote donor={donor} />
                </div>
              </Card>
              <Card title="Their visit">
                <VisitToday
                  visit={found.result.visit}
                  code={found.code}
                  donorId={donor.id}
                  onChange={(visit) => setFound({ code: found.code, result: { ...found.result, visit } })}
                />
              </Card>
              <Button type="button" variant="secondary" onClick={next}>
                Scan the next card
              </Button>
            </>
          )}
        </div>
      </div>
    </>
  );
}
