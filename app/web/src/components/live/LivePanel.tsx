// "Live map" on the page of one appeal: where the hospital, the person who
// asked and the donors are right now, a switch to share your own location,
// and a ride sent to where the donor is standing.
//
// Three promises this screen keeps:
//   - nothing about your location leaves this device before you agree;
//   - the street map (pictures from OpenStreetMap, another website) is only
//     loaded after you ask for it;
//   - everything the map shows is also in a list in words.
import { msg, rich, t } from '../../lib/i18n';
import { ltr } from '../../lib/compatibility';
import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { LocateFixed, LocateOff, MapPinned, Navigation } from 'lucide-react';
import { api, errorMessage } from '../../api';
import { kilometres, rupees, type RidePartner, type RideQuote } from '../../lib/care';
import { allowStreetMap, distanceKm, distanceText, secondsAgo, streetMapAllowed, type LivePerson, type LiveView } from '../../lib/live';
import { RideChip, SimulatedRides } from '../care';
import { Alert, Button } from '../ui';
import { pinsOf } from './pins';

const LiveMap = lazy(() => import('./LiveMap'));

/** How often the map asks the server for news, and how often this device sends its position. */
const ASK_EVERY_MS = 4000;
const SEND_EVERY_MS = 5000;
const STILL_HERE_MS = 20000;

const sharingKey = (appealId: string) => `pcbb.sharing.${appealId}`;
const remembered = (appealId: string): boolean => {
  try {
    return window.sessionStorage.getItem(sharingKey(appealId)) === 'yes';
  } catch {
    return false;
  }
};
const remember = (appealId: string, on: boolean): void => {
  try {
    if (on) window.sessionStorage.setItem(sharingKey(appealId), 'yes');
    else window.sessionStorage.removeItem(sharingKey(appealId));
  } catch {
    // Private browsing: sharing simply does not resume after a reload.
  }
};

const WHY_NO_FIX: Record<number, string> = {
  1: msg('Your browser did not allow this site to read your location. Allow it in the browser’s settings for this site, then try again'),
  2: msg('Your device could not work out where it is. Check that location is switched on'),
  3: msg('Your device took too long to work out where it is. Try again, near a window if you are indoors'),
};

// ------------------------------------------------------- Sharing a location

/**
 * Reads this device's position and sends it to the server every few
 * seconds, from the moment the person agrees until they stop or leave the
 * page.
 */
function useSharing(appealId: string, onSent: () => void) {
  const [on, setOn] = useState(false);
  const [error, setError] = useState('');
  const watch = useRef<number | null>(null);
  const lastSent = useRef(0);
  const rideOk = useRef<boolean | undefined>(undefined);

  const latest = useRef<{ latitude: number; longitude: number; accuracy: number } | null>(null);
  const beat = useRef<number | null>(null);

  const halt = useCallback(() => {
    if (watch.current !== null) navigator.geolocation?.clearWatch(watch.current);
    if (beat.current !== null) window.clearInterval(beat.current);
    watch.current = null;
    beat.current = null;
    latest.current = null;
    setOn(false);
  }, []);

  /** Sends the latest reading. */
  const send = useCallback(() => {
    if (!latest.current) return;
    lastSent.current = Date.now();
    const body = { ...latest.current, consent: true, rideOk: rideOk.current };
    // The choice about rides is sent once. After that the server keeps it.
    rideOk.current = undefined;
    api(`/live/appeals/${appealId}/me`, { method: 'PUT', body })
      .then(() => {
        setError('');
        onSent();
      })
      .catch((e) => {
        setError(errorMessage(e));
        halt();
      });
  }, [appealId, halt, onSent]);

  const start = useCallback(
    (allowRide?: boolean) => {
      if (!('geolocation' in navigator)) {
        setError(t('This browser cannot share a location'));
        return;
      }
      setError('');
      rideOk.current = allowRide;
      lastSent.current = 0;
      if (watch.current !== null) navigator.geolocation?.clearWatch(watch.current);
      watch.current = navigator.geolocation.watchPosition(
        (fix) => {
          latest.current = { latitude: fix.coords.latitude, longitude: fix.coords.longitude, accuracy: fix.coords.accuracy };
          if (Date.now() - lastSent.current >= SEND_EVERY_MS) send();
        },
        (problem) => {
          setError(t(WHY_NO_FIX[problem.code] ?? msg('Your location could not be read')));
          halt();
          remember(appealId, false);
        },
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
      );
      // A device that stands still reports nothing new. It still says "I am
      // here" a few times a minute, so that the others can see the position is current.
      if (beat.current !== null) window.clearInterval(beat.current);
      beat.current = window.setInterval(() => {
        if (Date.now() - lastSent.current >= STILL_HERE_MS) send();
      }, SEND_EVERY_MS);
      remember(appealId, true);
      setOn(true);
    },
    [appealId, halt, send],
  );

  const stop = useCallback(async () => {
    halt();
    remember(appealId, false);
    try {
      await api(`/live/appeals/${appealId}/me`, { method: 'DELETE' });
    } catch (e) {
      setError(errorMessage(e));
    }
    onSent();
  }, [appealId, halt, onSent]);

  /** Changes "a ride may be sent to me" while sharing. It goes out with the next position. */
  const setRideOk = useCallback(
    (allow: boolean) => {
      rideOk.current = allow;
      send();
    },
    [send],
  );

  // Leaving the page stops the reading. The last position fades and is then deleted by the server.
  useEffect(() => halt, [halt]);

  return { on, error, start, stop, setRideOk };
}

function ShareControl({ view, sharing }: { view: LiveView; sharing: ReturnType<typeof useSharing> }) {
  const [asking, setAsking] = useState(false);
  const [allowRide, setAllowRide] = useState(true);
  const [rideOk, setRideOkShown] = useState(view.me.rideOk);
  const isDonor = view.me.role === 'DONOR';
  
  const mine = view.people.find((person) => person.isMe);
  useEffect(() => setRideOkShown(view.me.rideOk), [view.me.rideOk]);

  function agree(event: FormEvent) {
    event.preventDefault();
    setAsking(false);
    sharing.start(isDonor ? allowRide : undefined);
  }

  if (sharing.on || view.me.sharing) {
    return (
      <div className="space-y-3">
        <p className="flex items-start gap-2 text-slate-800" role="status">
          <LocateFixed className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
          <span>
            {sharing.on ? (
              <>
                {rich(isDonor ? '{bold} with the person who asked for the blood.' : '{bold} with the donors who offered to give.', {
                  bold: <strong className="font-semibold">{t('You are sharing your location')}</strong>,
                })}{' '}
                {mine ? t('Last sent {ago}.', { ago: secondsAgo(mine.updatedAt) }) : t('Finding where you are…')} {t('Keep this page open.')}
              </>
            ) : (
              <>
                <strong className="font-semibold">{t('Your location was shared earlier')}</strong>
                {mine ? `, ${t('last sent {ago}', { ago: secondsAgo(mine.updatedAt) })}` : ''}. {t('It is not being updated from this page.')}
              </>
            )}
          </span>
        </p>
        {isDonor && sharing.on && (
          <label className="flex min-h-11 items-start gap-3 text-slate-800">
            <input
              type="checkbox"
              className="mt-1 h-5 w-5 shrink-0 accent-brand-600"
              checked={rideOk}
              onChange={(event) => {
                setRideOkShown(event.target.checked);
                sharing.setRideOk(event.target.checked);
              }}
            />
            <span>{t('The person who asked may send a ride to where I am')}</span>
          </label>
        )}
        <div className="flex flex-wrap gap-3">
          {!sharing.on && <Button onClick={() => sharing.start()}>{t('Share from this page again')}</Button>}
          <Button variant="secondary" onClick={() => void sharing.stop()}>
            <LocateOff className="h-4 w-4" aria-hidden="true" />
            {t('Stop sharing')}
          </Button>
        </div>
      </div>
    );
  }

  if (!asking) {
    return (
      <div>
        <p className="text-slate-800">
          {isDonor ? t('Let the person who asked see you coming, and get a ride sent to where you are.') : t('Let the donors see where to come.')}{' '}
          {t('Nothing is shared until you agree.')}
        </p>
        <Button className="mt-3" onClick={() => setAsking(true)}>
          <LocateFixed className="h-4 w-4" aria-hidden="true" />
          {t('Share my location')}
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={agree} className="rounded-xl bg-slate-100 p-4 sm:p-5" aria-labelledby="share-consent-title">
      <h3 id="share-consent-title" className="font-semibold text-slate-950">
        {t('Before you share your location')}
      </h3>
      <ul className="mt-2 list-disc space-y-1.5 ps-5 text-sm text-slate-800">
        <li>{isDonor ? t('It is shown to the person who asked for the blood and to PCBB blood bank staff, for this request only.') : t('It is shown to the donors who offered to give and to PCBB blood bank staff, for this request only.')}</li>
        <li>{t('Only your latest position is kept, never the route you took.')}</li>
        <li>
          {t('It is deleted when you stop, when the request ends or your offer is withdrawn, and after {n} minutes without news from this page.', { n: view.rules.forgetMinutes })}
        </li>
        <li>{t('Your browser will ask for permission as well. You can stop at any time.')}</li>
      </ul>
      {isDonor && (
        <label className="mt-3 flex min-h-11 items-start gap-3 text-slate-800">
          <input type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-brand-600" checked={allowRide} onChange={(event) => setAllowRide(event.target.checked)} />
          <span>{t('The person who asked may send a ride to where I am')}</span>
        </label>
      )}
      <div className="mt-4 flex flex-wrap gap-3">
        <Button type="submit">{t('Agree and share')}</Button>
        <Button type="button" variant="secondary" onClick={() => setAsking(false)}>
          {t('Not now')}
        </Button>
      </div>
    </form>
  );
}

// ------------------------------------------------------------------- Rides

const partnerOf = (partners: RidePartner[], id: string) => partners.find((partner) => partner.id === id);

/** Choose a ride company and send the ride. `who` says whose ride it is: "Omar Donor" or "me". */
function BookRide({ options, partners, title, button, onBook }: { options: RideQuote[]; partners: RidePartner[]; title: string; button: string; onBook: (partner: string) => Promise<void> }) {
  const name = useId();
  const [choice, setChoice] = useState(options[0]?.partner ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      await onBook(choice);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="mt-2">
      <fieldset>
        <legend className="text-sm font-medium text-slate-800">{title}</legend>
        <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
          {options.map((option) => {
            const partner = partnerOf(partners, option.partner);
            return (
              <label key={option.partner} className="flex min-h-11 items-center gap-2 text-slate-900">
                <input type="radio" name={name} className="h-5 w-5 accent-brand-600" checked={choice === option.partner} onChange={() => setChoice(option.partner)} />
                <span>
                  {rich('{company}, {vehicle}, {km}, about {n} minutes, {amount} paid by PCBB', {
                    company: <bdi className="font-semibold">{partner?.name ?? option.partner}</bdi>,
                    vehicle: t(partner?.vehicleLabel ?? 'Car').toLowerCase(),
                    km: <bdi>{kilometres(option.distanceKm)}</bdi>,
                    n: option.minutes,
                    amount: <bdi className="tabular-nums">{rupees(option.fareRupees)}</bdi>,
                  })}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      {error && (
        <div className="mt-2">
          <Alert>{error}</Alert>
        </div>
      )}
      <Button type="submit" className="mt-2" disabled={busy || !choice}>
        <Navigation className="h-4 w-4" aria-hidden="true" />
        {busy ? 'Booking…' : button}
      </Button>
    </form>
  );
}

function Rides({ view, act }: { view: LiveView; act: (path: string, body?: object) => Promise<void> }) {
  const [error, setError] = useState('');
  if (view.rides.length === 0) return null;
  return (
    <div>
      <h3 className="font-semibold text-slate-950">{t('Rides')}</h3>
      {error && (
        <div className="mt-2">
          <Alert>{error}</Alert>
        </div>
      )}
      <ul className="mt-2 divide-y divide-slate-200 border-y border-slate-200">
        {view.rides.map((ride) => (
          <li key={ride.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-slate-900">
                <span className="font-semibold">
                  {ride.donorName === 'You' ? t('{company} for you', { company: ride.partner.name }) : t('{company} for {name}', { company: ride.partner.name, name: ride.donorName })}
                </span>
                <RideChip status={ride.status} />
              </p>
              <p className="mt-0.5 text-sm text-slate-700">
                {ride.driver ? <bdi>{`${ride.driver.name}, ${ride.driver.vehicle}, ${ride.driver.plate}.`}</bdi> : t('Looking for a driver.')}{' '}
                {t('To {hospital}, {km}.', { hospital: view.appeal.hospitalName, km: ltr(kilometres(ride.distanceKm)) })}{' '}
                {view.me.role === 'DONOR' && (
                  <Link to={`/rides/${ride.id}`} className="font-medium text-blue-800 underline">
                    {t('Ride {number}', { number: ltr(ride.number) })}
                  </Link>
                )}
              </p>
            </div>
            {ride.can.cancel && (
              <Button
                variant="secondary"
                aria-label={ride.donorName === 'You' ? t('Cancel the ride for you') : t('Cancel the ride for {name}', { name: ride.donorName })}
                onClick={() => {
                  setError('');
                  act(`/rides/${ride.id}/cancel`).catch((e) => setError(errorMessage(e)));
                }}
              >
                {t('Cancel ride')}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ------------------------------------------------------ The list in words

function whereText(person: LivePerson, view: LiveView): string {
  const hospital = view.places.find((place) => place.kind === 'HOSPITAL');
  const far = hospital ? t('{distance} from the hospital', { distance: distanceText(distanceKm(person.point, hospital.point)) }) : t('on the map');
  const sure = person.accuracy !== null && person.accuracy > 150 ? `, ${t('give or take {distance}', { distance: distanceText(person.accuracy / 1000) })}` : '';
  return `${far}${sure}, ${person.stale ? t('last seen {ago}', { ago: secondsAgo(person.updatedAt) }) : t('updated {ago}', { ago: secondsAgo(person.updatedAt) })}`;
}

function WhoIsWhere({ view }: { view: LiveView }) {
  return (
    <div>
      <h3 className="font-semibold text-slate-950">{t('Who is where')}</h3>
      <ul className="mt-2 space-y-1.5 text-slate-800" aria-label={t('Who is where')}>
        {view.places.map((place) => (
          <li key={`${place.kind}-${place.name}`} className="flex gap-2">
            <span aria-hidden="true" className={`mt-1.5 h-3 w-3 shrink-0 rounded-sm ${place.kind === 'HOSPITAL' ? 'bg-brand-600' : 'border-2 border-brand-600 bg-white'}`} />
            <span>
              <bdi className="font-medium text-slate-950">{place.name}</bdi>, {place.kind === 'HOSPITAL' ? t('the hospital of this request') : t('PCBB donation centre')}
            </span>
          </li>
        ))}
        {view.people.map((person) => (
          <li key={person.key} className={`flex gap-2 ${person.stale ? 'text-slate-600' : ''}`}>
            <span aria-hidden="true" className={`mt-1.5 h-3 w-3 shrink-0 rounded-full ${person.kind === 'DONOR' ? 'bg-blue-700' : 'bg-emerald-700'}`} />
            <span>
              <bdi className="font-medium text-slate-950">{person.label === 'You' ? t('You') : person.label}</bdi>
              {person.isMe ? '' : person.kind === 'DONOR' ? `, ${t('donor')}` : ''}: {whereText(person, view)}
            </span>
          </li>
        ))}
        {view.rides
          .filter((ride) => ride.driverPoint)
          .map((ride) => {
            const hospital = view.places.find((place) => place.kind === 'HOSPITAL');
            return (
              <li key={ride.id} className="flex gap-2">
                <span aria-hidden="true" className="mt-1.5 h-3 w-3 shrink-0 rotate-45 fixed-colours bg-slate-900" />
                <span>
                  <span className="font-medium text-slate-950">{t('{company} driver', { company: ride.partner.name })}</span>
                  {hospital ? `: ${t('{distance} from the hospital', { distance: distanceText(distanceKm(ride.driverPoint!, hospital.point)) })}` : ''}
                </span>
              </li>
            );
          })}
      </ul>
      {view.people.length === 0 && <p className="mt-2 text-slate-700">{t('Nobody is sharing a location yet.')}</p>}
      {view.places.length === 0 ? (
        <p className="mt-2 text-sm text-slate-600">{t('{city} is not on the PCBB map yet, so the hospital is not shown and rides are not offered.', { city: view.appeal.city })}</p>
      ) : (
        <p className="mt-2 text-sm text-slate-600">
          <strong className="font-semibold text-slate-800">{t('Demo.')}</strong> {t('The hospitals and centres are made up, so their spots on the map are approximate.')}
        </p>
      )}
    </div>
  );
}

// ------------------------------------------------------------- The panel

export function LivePanel({ appealId }: { appealId: string }) {
  const [view, setView] = useState<LiveView | null>(null);
  const [gone, setGone] = useState(false);
  const [mapOn, setMapOn] = useState(streetMapAllowed);
  const [, setTick] = useState(0);

  const ask = useCallback(() => {
    api<LiveView>(`/live/appeals/${appealId}`)
      .then(setView)
      // No longer part of this appeal (an offer withdrawn, say): the panel goes away.
      .catch(() => setGone(true));
  }, [appealId]);

  useEffect(() => {
    ask();
    const timer = window.setInterval(() => {
      // A page nobody is looking at does not keep asking.
      if (!document.hidden) ask();
      setTick((n) => n + 1);
    }, ASK_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [ask]);

  const sharing = useSharing(appealId, ask);
  // Sharing that was on before a reload carries on, on the device that started it.
  const resumed = useRef(false);
  useEffect(() => {
    if (!resumed.current && view?.live && view.me.sharing && remembered(appealId)) {
      resumed.current = true;
      sharing.start();
    }
  }, [view, appealId, sharing]);

  const act = useCallback(
    async (path: string, body: object = {}) => {
      await api(`/live/appeals/${appealId}${path}`, { method: 'POST', body });
      ask();
    },
    [appealId, ask],
  );

  const pins = useMemo(() => (view ? pinsOf(view.places, view.people, view.rides) : []), [view]);

  if (gone || !view || !view.live) return null;
  const waiting = view.donors.filter((donor) => !view.rides.some((ride) => ride.offerId === donor.offerId && ride.status !== 'CANCELLED'));

  return (
    <section aria-labelledby="live-title" className="space-y-5">
      <div>
        <h2 id="live-title" className="flex items-center gap-2 text-lg font-semibold text-slate-950">
          <MapPinned className="h-5 w-5 text-brand-700" aria-hidden="true" />
          {t('Live map')}
        </h2>
        <p className="mt-1 text-slate-700">
          {view.me.role === 'DONOR'
            ? t('See where the hospital and the person who asked are, and let them see you coming.')
            : view.me.role === 'OWNER'
              ? t('See where the donors who offered are, and send a ride to bring one in.')
              : t('Where the people in this request are right now. Blood bank staff can look but do not share.')}
        </p>
      </div>

      {sharing.error && <Alert>{sharing.error}</Alert>}
      {view.me.canShare && <ShareControl view={view} sharing={sharing} />}

      {mapOn ? (
        <Suspense fallback={<p className="text-slate-600">{t('Loading the map…')}</p>}>
          <LiveMap pins={pins} />
        </Suspense>
      ) : (
        <div className="rounded-xl bg-slate-100 p-4 sm:p-5">
          <p className="text-sm text-slate-800">
            {t('The street map is drawn with pictures from OpenStreetMap, a separate website. When you open it, OpenStreetMap sees your internet address and roughly which area you are looking at. It is never told where anyone is. The list below works without it.')}
          </p>
          <Button
            variant="secondary"
            className="mt-3"
            onClick={() => {
              allowStreetMap();
              setMapOn(true);
            }}
          >
            {t('Show the street map')}
          </Button>
        </div>
      )}

      <WhoIsWhere view={view} />
      <Rides view={view} act={act} />

      {view.me.role === 'DONOR' && view.me.offerId && view.me.canBookRide && (view.me.rideOptions?.length ?? 0) > 0 && (
        <div>
          <h3 className="font-semibold text-slate-950">{t('A free ride to the hospital')}</h3>
          <BookRide
            options={view.me.rideOptions!}
            partners={view.partners}
            title={t('From where you are now. Choose a ride:')}
            button={t('Book my ride')}
            onBook={(partner) => act(`/offers/${view.me.offerId}/ride`, { partner })}
          />
        </div>
      )}

      {view.me.role === 'OWNER' && waiting.length > 0 && (
        <div>
          <h3 className="font-semibold text-slate-950">{t('Send a ride for a donor')}</h3>
          <ul className="mt-2 divide-y divide-slate-200 border-y border-slate-200">
            {waiting.map((donor) => (
              <li key={donor.offerId} className="py-3">
                <p className="font-medium text-slate-950">{donor.name}</p>
                {donor.canSendRide ? (
                  <BookRide
                    options={donor.rideOptions}
                    partners={view.partners}
                    title={t('From where {name} is now, to {hospital}. Choose a ride:', { name: donor.name, hospital: view.appeal.hospitalName })}
                    button={t('Send the ride for {name}', { name: donor.name })}
                    onBook={(partner) => act(`/offers/${donor.offerId}/ride`, { partner })}
                  />
                ) : (
                  <p className="text-sm text-slate-700">{donor.whyNot}.</p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {(view.rides.length > 0 || view.me.role !== 'STAFF') && view.places.length > 0 && <SimulatedRides names={view.partners.map((partner) => partner.name)} />}
    </section>
  );
}
