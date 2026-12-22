// The form that books a free ride: to the donation centre, or back home.
//
// A donor books for themselves. Blood bank staff open it from a donor's page
// and book for that donor at the counter (the address carries ?donor=<id>).
//
// What is on offer comes from the server (`/rides/options`), so the form
// never shows a ride that would be refused.
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { SimulatedRides, TripRoute, VehicleIcon } from '../components/care';
import { Alert, Button, ButtonLink, Card, Field, PageTitle, Select } from '../components/ui';
import {
  DIRECTION_LABELS, kilometres, rupees, type RideDetail, type RideDirection, type RideOptions, type RideQuote,
} from '../lib/care';
import { formatDate, formatDateTime } from '../lib/format';
import { useLoad } from '../lib/hooks';

/** 2026-12-22T14:30, in the reader's own time zone: the form a date-and-time box takes. */
function localStamp(date: Date): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

const radioCard = (chosen: boolean, off = false): string =>
  `flex min-h-11 items-start gap-3 rounded-lg border p-3 ${off ? 'cursor-not-allowed bg-slate-50 text-slate-500' : 'cursor-pointer'} ${
    chosen ? 'border-brand-700 bg-brand-50' : 'border-slate-300 bg-white'
  }`;

export function RideNew() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const forDonor = user?.role === 'DONOR' ? null : params.get('donor');
  const query = forDonor ? `?donorId=${encodeURIComponent(forDonor)}` : '';
  const options = useLoad<RideOptions>(user?.role === 'DONOR' || forDonor ? `/rides/options${query}` : null);

  const [direction, setDirection] = useState<RideDirection | ''>('');
  const [centreId, setCentreId] = useState('');
  const [place, setPlace] = useState<'registered' | 'other'>('registered');
  const [otherAddress, setOtherAddress] = useState('');
  const [when, setWhen] = useState<'now' | 'later'>('now');
  const [pickupAt, setPickupAt] = useState('');
  const [partner, setPartner] = useState('');
  const [consent, setConsent] = useState(false);
  const [quotes, setQuotes] = useState<RideQuote[] | null>(null);
  const [problems, setProblems] = useState<{ direction?: string; otherAddress?: string; pickupAt?: string; partner?: string; consent?: string }>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const data = options.data;
  // Start on the ride that is open to this donor, and on the centre it uses.
  useEffect(() => {
    if (!data) return;
    const first: RideDirection | '' = data.toCentre.allowed ? 'TO_CENTRE' : data.home.allowed ? 'HOME' : '';
    setDirection(first);
    setCentreId((first === 'HOME' ? data.homeCentreId : null) ?? data.centres[0]?.id ?? '');
  }, [data]);

  const typed = otherAddress.trim();
  const address = place === 'other' ? typed : null;
  const addressReady = place === 'registered' || typed.length >= 8;

  // "What would this trip cost?" Asked again when the trip changes. While
  // the address is being typed, the question waits until the typing pauses.
  useEffect(() => {
    if (!centreId || !addressReady) {
      setQuotes(null);
      return;
    }
    let current = true;
    const timer = setTimeout(
      () => {
        api<{ options: RideQuote[] }>('/rides/quote', { method: 'POST', body: { centreId, address, ...(forDonor ? { donorId: forDonor } : {}) } })
          .then((answer) => current && setQuotes(answer.options))
          .catch(() => current && setQuotes(null));
      },
      place === 'other' ? 500 : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [centreId, address, addressReady, place, forDonor]);

  if (!user) return null;
  const isDonor = user.role === 'DONOR';
  const back = forDonor ? `/donors/${forDonor}` : '/rides';
  const your = isDonor ? 'your' : "the donor's";

  if (!isDonor && !forDonor) {
    return (
      <>
        <PageTitle title="Book a ride" />
        <Alert kind="info">
          A ride is booked for one donor. Open the donor from the{' '}
          <Link to="/donors" className="font-semibold underline">
            donor list
          </Link>{' '}
          and choose “Book a ride”.
        </Alert>
      </>
    );
  }
  if (options.error) {
    return (
      <>
        <PageTitle title="Book a ride" />
        <Alert>{options.error}</Alert>
      </>
    );
  }
  if (!data) return <p className="text-slate-600">Loading…</p>;

  const allowance = { TO_CENTRE: data.toCentre, HOME: data.home };
  const nothingOpen = !data.toCentre.allowed && !data.home.allowed;
  const centre = data.centres.find((c) => c.id === centreId);
  const now = new Date();
  const latest = new Date(now.getTime() + (direction === 'HOME' ? 1 : data.rules.maxDaysAhead) * 24 * 3600 * 1000);
  const waitsUntil = data.earliestDay > localStamp(now).slice(0, 10) ? data.earliestDay : null;
  const picked = quotes?.find((q) => q.partner === partner) ?? null;
  const pickedCompany = data.partners.find((p) => p.id === partner);

  function check() {
    const found: typeof problems = {};
    if (!direction) found.direction = 'Choose where the ride goes';
    if (place === 'other' && typed.length < 8) found.otherAddress = 'Enter the full address: house, street and area';
    if (when === 'later') {
      const chosen = pickupAt ? new Date(pickupAt) : null;
      if (!chosen || Number.isNaN(chosen.getTime())) found.pickupAt = 'Choose the pickup date and time';
      else if (chosen.getTime() < Date.now()) found.pickupAt = 'That time has already passed';
      else if (chosen.getTime() > latest.getTime()) {
        found.pickupAt = direction === 'HOME' ? 'A ride home is for today. Choose a time within the next day' : `Choose a time within the next ${data!.rules.maxDaysAhead} days`;
      }
    }
    if (!partner) found.partner = 'Choose a motorbike or a car';
    if (!consent) found.consent = 'Tick the box so the driver can find and call ' + (isDonor ? 'you' : 'the donor');
    return found;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    const found = check();
    setProblems(found);
    const first = Object.keys(found)[0];
    if (first) {
      // Put the keyboard on the first part that needs attention.
      document.getElementById(first === 'direction' ? 'direction-TO_CENTRE' : first === 'partner' ? `partner-${quotes?.[0]?.partner ?? ''}` : first)?.focus();
      return;
    }
    setBusy(true);
    try {
      const ride = await api<RideDetail>('/rides', {
        method: 'POST',
        body: {
          ...(forDonor ? { donorId: forDonor } : {}),
          direction,
          centreId,
          partner,
          address,
          pickupAt: when === 'later' ? new Date(pickupAt).toISOString() : null,
          shareConsent: true,
        },
      });
      navigate(`/rides/${ride.id}`, { state: { justBooked: true } });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="mb-2 text-sm">
        <Link to={back} className="font-medium text-blue-800 underline">
          ← {forDonor ? 'Back to the donor' : 'Rides'}
        </Link>
      </p>
      <PageTitle title={isDonor ? 'Book a ride' : `Book a ride for ${data.donor.fullName}`} tabTitle="Book a ride" />

      {nothingOpen ? (
        <div className="max-w-2xl space-y-4">
          <Alert kind="info">
            <p className="font-semibold">No ride can be booked right now.</p>
            <p className="mt-1">{data.toCentre.reason}.</p>
            {data.home.reason && data.home.reason !== data.toCentre.reason && <p className="mt-1">{data.home.reason}.</p>}
          </Alert>
          {data.openRide && <ButtonLink to={`/rides/${data.openRide.id}`}>Open ride {data.openRide.number}</ButtonLink>}
        </div>
      ) : (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <form onSubmit={submit} className="space-y-6" noValidate>
            {error && <Alert>{error}</Alert>}

            <fieldset>
              <legend className="block text-sm font-medium text-slate-800">Where to?</legend>
              <div className="mt-1 grid gap-2 sm:grid-cols-2">
                {(['TO_CENTRE', 'HOME'] as const).map((way) => {
                  const open = allowance[way].allowed;
                  return (
                    <label key={way} className={radioCard(direction === way, !open)}>
                      <input
                        id={`direction-${way}`}
                        type="radio"
                        className="mt-0.5 h-5 w-5"
                        name="direction"
                        disabled={!open}
                        checked={direction === way}
                        aria-describedby={`direction-${way}-note`}
                        onChange={() => {
                          setDirection(way);
                          if (way === 'HOME' && data.homeCentreId) setCentreId(data.homeCentreId);
                        }}
                      />
                      <span>
                        <span className="block font-semibold">{DIRECTION_LABELS[way]}</span>
                        <span id={`direction-${way}-note`} className="block text-sm text-slate-700">
                          {open ? (way === 'TO_CENTRE' ? 'From your door to the donation centre.' : 'From the centre to your door.') : `${allowance[way].reason}.`}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
              {problems.direction && <p className="mt-1 text-sm font-medium text-red-700">{problems.direction}</p>}
            </fieldset>

            {data.centres.length > 1 ? (
              <Select id="centreId" label="Donation centre" value={centreId} onChange={(e) => setCentreId(e.target.value)}>
                {data.centres.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            ) : (
              centre && (
                <div>
                  <p className="text-sm font-medium text-slate-800">Donation centre</p>
                  <p className="mt-1">
                    <span className="font-semibold">{centre.name}</span>
                    <span className="block text-sm text-slate-700">{centre.address}</span>
                  </p>
                </div>
              )
            )}

            <fieldset>
              <legend className="block text-sm font-medium text-slate-800">{direction === 'HOME' ? 'Drop-off address' : 'Pickup address'}</legend>
              <div className="mt-1 space-y-2">
                <label className={radioCard(place === 'registered')}>
                  <input type="radio" className="mt-0.5 h-5 w-5" name="place" checked={place === 'registered'} onChange={() => setPlace('registered')} />
                  <span>
                    <span className="block font-semibold">{isDonor ? 'My registered address' : 'Registered address'}</span>
                    <span className="block text-sm text-slate-700">{data.donor.registeredAddress}</span>
                  </span>
                </label>
                <label className={radioCard(place === 'other')}>
                  <input type="radio" className="mt-0.5 h-5 w-5" name="place" checked={place === 'other'} onChange={() => setPlace('other')} />
                  <span className="font-semibold">Another address in {data.donor.city}</span>
                </label>
              </div>
              {place === 'other' && (
                <div className="mt-3">
                  <Field
                    id="otherAddress"
                    label="Address"
                    hint="House, street and area."
                    autoComplete="street-address"
                    maxLength={200}
                    value={otherAddress}
                    onChange={(e) => setOtherAddress(e.target.value)}
                    error={problems.otherAddress}
                  />
                </div>
              )}
            </fieldset>

            <fieldset>
              <legend className="block text-sm font-medium text-slate-800">When?</legend>
              <div className="mt-1 grid gap-2 sm:grid-cols-2">
                <label className={radioCard(when === 'now')}>
                  <input type="radio" className="mt-0.5 h-5 w-5" name="when" checked={when === 'now'} onChange={() => setWhen('now')} />
                  <span className="font-semibold">As soon as possible</span>
                </label>
                <label className={radioCard(when === 'later')}>
                  <input type="radio" className="mt-0.5 h-5 w-5" name="when" checked={when === 'later'} onChange={() => setWhen('later')} />
                  <span className="font-semibold">At a time I choose</span>
                </label>
              </div>
              {when === 'later' && (
                <div className="mt-3 max-w-xs">
                  <Field
                    id="pickupAt"
                    label="Pickup date and time"
                    type="datetime-local"
                    min={localStamp(now)}
                    max={localStamp(latest)}
                    value={pickupAt}
                    onChange={(e) => setPickupAt(e.target.value)}
                    error={problems.pickupAt}
                  />
                </div>
              )}
              {direction === 'TO_CENTRE' && waitsUntil && (
                <p className="mt-2 text-sm text-slate-700">
                  {isDonor ? 'You' : 'This donor'} can donate again from {formatDate(waitsUntil)}, so choose a time on or after that day.
                </p>
              )}
            </fieldset>

            <fieldset>
              <legend className="block text-sm font-medium text-slate-800">Which ride?</legend>
              {/* Read out when the prices arrive, so a screen reader user knows the choices are there. */}
              <p className={quotes ? 'sr-only' : 'mt-1 text-sm text-slate-600'} role="status">
                {quotes ? `${quotes.length} rides on offer.` : addressReady ? 'Asking for prices…' : 'Enter the address to see the rides on offer.'}
              </p>
              <div className="mt-1 grid gap-2 sm:grid-cols-2">
                {quotes?.map((quote) => {
                  const company = data.partners.find((p) => p.id === quote.partner);
                  if (!company) return null;
                  return (
                    <label key={quote.partner} className={radioCard(partner === quote.partner)}>
                      <input
                        id={`partner-${quote.partner}`}
                        type="radio"
                        className="mt-0.5 h-5 w-5"
                        name="partner"
                        checked={partner === quote.partner}
                        onChange={() => setPartner(quote.partner)}
                      />
                      <span className="flex-1">
                        <span className="flex items-center gap-2 font-semibold">
                          <VehicleIcon partner={company} />
                          {company.vehicleLabel}
                          <span className="font-normal text-slate-700">{company.name}, simulated</span>
                        </span>
                        <span className="block text-sm text-slate-700">
                          About {quote.minutes} minutes, {kilometres(quote.distanceKm)}
                          {company.seats && company.seats > 1 ? `. Room for ${company.seats}.` : '.'}
                        </span>
                        <span className="mt-1 block text-sm">
                          <span className="font-semibold">Free for {isDonor ? 'you' : 'the donor'}.</span> PCBB pays {rupees(quote.fareRupees)}.
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
              {problems.partner && <p className="mt-1 text-sm font-medium text-red-700">{problems.partner}</p>}
            </fieldset>

            <div>
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  id="consent"
                  type="checkbox"
                  className="mt-0.5 h-5 w-5 shrink-0"
                  checked={consent}
                  aria-invalid={problems.consent ? true : undefined}
                  aria-describedby="consent-note"
                  onChange={(e) => setConsent(e.target.checked)}
                />
                <span>
                  <span className="font-medium">
                    Share {your} first name, mobile number and this address with the ride company, for this trip only.
                  </span>
                  <span id="consent-note" className="block text-sm text-slate-700">
                    The driver needs them to find and call {isDonor ? 'you' : 'the donor'}. Nothing else is shared: no CNIC, no blood group, no
                    health details.
                  </span>
                </span>
              </label>
              {problems.consent && <p className="mt-1 text-sm font-medium text-red-700">{problems.consent}</p>}
            </div>

            <div className="flex flex-wrap gap-3">
              <Button type="submit" disabled={busy}>
                {busy ? 'Booking…' : 'Book this ride'}
              </Button>
              <ButtonLink to={back} variant="secondary">
                Cancel
              </ButtonLink>
            </div>
            <SimulatedRides names={data.partners.map((p) => p.name)} />
          </form>
        </Card>

        {/* The trip so far, filling in as the choices are made. Beside the
            form on a wide screen; a phone shows the form alone, which already
            says all of this. */}
        <aside aria-label="The trip so far" className="hidden lg:sticky lg:top-6 lg:block">
          <Card title="Your trip">
            <TripRoute
              toCentre={direction !== 'HOME'}
              doorstep={place === 'registered' ? data.donor.registeredAddress : typed || 'Address not entered yet'}
              centre={centre ?? null}
            />
            <dl className="mt-5 space-y-2 border-t border-slate-200 pt-4 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-slate-600">When</dt>
                <dd className="text-right font-medium">
                  {when === 'now' ? 'As soon as possible' : pickupAt ? formatDateTime(new Date(pickupAt).toISOString()) : 'Time not chosen yet'}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-600">Ride</dt>
                <dd className="text-right font-medium">
                  {picked && pickedCompany ? `${pickedCompany.vehicleLabel}, about ${picked.minutes} minutes` : 'Not chosen yet'}
                </dd>
              </div>
              {picked && (
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-600">PCBB pays</dt>
                  <dd className="text-right font-medium tabular-nums">{rupees(picked.fareRupees)}</dd>
                </div>
              )}
            </dl>
            <p className="mt-4 flex items-baseline justify-between gap-4 border-t border-slate-200 pt-4">
              <span className="font-semibold">{isDonor ? 'You pay' : 'The donor pays'}</span>
              <span className="font-display text-2xl font-bold tabular-nums text-emerald-800">Rs 0</span>
            </p>
          </Card>
        </aside>
        </div>
      )}
    </>
  );
}
