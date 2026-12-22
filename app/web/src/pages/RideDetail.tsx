// One ride: what is happening right now, the driver, the trip, and the
// button to call it off.
//
// While a ride is under way the screen asks the server for news every few
// seconds, so the donor can watch it without touching anything.
import { ltr } from '../lib/compatibility';
import { rich, t } from '../lib/i18n';
import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { RideChip, RideProgress, SimulatedRides, TripRoute, VehicleIcon } from '../components/care';
import { Facts } from '../components/supply';
import { Alert, Button, ButtonLink, Card, PageTitle } from '../components/ui';
import { canBookRides, DIRECTION_LABELS, isOpenRide, kilometres, rideHeadline, rupees, type RideDetail as Ride } from '../lib/care';
import { formatDateTime } from '../lib/format';
import { useLoad } from '../lib/hooks';

const ASK_EVERY_MS = 3000;

/** One line under the headline: what the donor should do or expect next. */
function nextStep(ride: Ride): string {
  const toCentre = ride.direction === 'TO_CENTRE';
  switch (ride.status) {
    case 'BOOKED':
      return new Date(ride.pickupAt).getTime() - Date.now() > 2 * 60 * 1000
        ? t('A driver is found shortly before {when}. You can close this page and come back.', { when: formatDateTime(ride.pickupAt) })
        : t('This usually takes a few moments.');
    case 'DRIVER_ASSIGNED':
      return toCentre ? t('Please be ready at the door.') : t('Please wait at the entrance of the centre.');
    case 'ARRIVED':
      return t('Look for the {vehicle} with the number plate {plate}.', { vehicle: ride.driver?.vehicle ?? t('vehicle'), plate: ltr(ride.driver?.plate ?? '') });
    case 'ON_TRIP':
      return t('About {n} minutes on a real road.', { n: ride.minutes });
    case 'COMPLETED':
      return toCentre ? t('Thank you for coming to donate. The staff at the desk are expecting you.') : t('Thank you for donating. Rest, and drink plenty of water today.');
    case 'CANCELLED':
      return t('Nothing was charged. You can book another ride whenever you like.');
  }
}

export function RideDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const location = useLocation();
  const { data: ride, error, reload, put } = useLoad<Ride>(`/rides/${id}`);
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const justBooked = Boolean((location.state as { justBooked?: boolean } | null)?.justBooked);

  // Ask for news while the ride is under way. Stops by itself once it is over.
  const live = ride ? isOpenRide(ride.status) : false;
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(reload, ASK_EVERY_MS);
    return () => clearInterval(timer);
  }, [live, reload]);

  if (!user) return null;
  const isDonor = user.role === 'DONOR';

  if (error && !ride) {
    return (
      <>
        <Alert>{error}</Alert>
        <p className="mt-4">
          <Link to="/rides" className="font-medium text-blue-800 underline">
            {t('Back to rides')}
          </Link>
        </p>
      </>
    );
  }
  if (!ride) return <p className="text-slate-600">{t('Loading…')}</p>;

  async function cancel() {
    setProblem('');
    setBusy(true);
    try {
      put(await api<Ride>(`/rides/${ride!.id}/cancel`, { method: 'POST' }));
      setConfirming(false);
    } catch (e) {
      setProblem(errorMessage(e));
      reload();
    } finally {
      setBusy(false);
    }
  }

  const toCentre = ride.direction === 'TO_CENTRE';
  const doorstep = ride.address ?? t('Hidden for your role');
  const headline = isDonor ? rideHeadline(ride) : `${t(DIRECTION_LABELS[ride.direction])}${ride.donor ? `, ${ride.donor.fullName}` : ''}`;
  const arrivedToDonate = ride.status === 'COMPLETED' && toCentre;

  return (
    <>
      <p className="mb-2 text-sm">
        <Link to="/rides" className="font-medium text-blue-800 underline">
          <span aria-hidden="true" className="rtl:hidden">← </span>
          <span aria-hidden="true" className="ltr:hidden">→ </span>
          {t('Rides')}
        </Link>
      </p>
      <PageTitle title={t('Ride {number}', { number: ltr(ride.number) })} tabTitle={t('Ride')} />

      <div className="space-y-6">
        {justBooked && ride.status === 'BOOKED' && <Alert kind="success">{t('Ride booked. There is nothing to pay.')}</Alert>}

        <section aria-labelledby="ride-now" className="rounded-2xl border border-slate-200 bg-white p-6">
          {/* Read out when it changes, so the ride can be followed without looking. */}
          <div role="status" aria-live="polite">
            <h2 id="ride-now" className="text-2xl font-bold">
              {headline}
            </h2>
            <p className="mt-1 text-slate-700">{isDonor ? nextStep(ride) : <RideChip status={ride.status} />}</p>
          </div>

          {ride.driver && ride.status !== 'CANCELLED' && (
            <div className="mt-5 flex items-center gap-4 border-t border-slate-200 pt-5">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-700">
                <VehicleIcon partner={ride.partner} className="h-6 w-6" />
              </span>
              <div>
                <p className="font-semibold">
                  {rich(isDonor ? '{name} is your driver' : '{name} is the driver', { name: <bdi>{ride.driver.name}</bdi> })}
                </p>
                <p className="text-slate-700">
                  <bdi>{ride.driver.vehicle}</bdi> · <bdi className="font-mono font-semibold tracking-wide text-slate-900">{ride.driver.plate}</bdi>
                </p>
              </div>
            </div>
          )}

          <div className="mt-6 border-t border-slate-200 pt-6">
            <RideProgress ride={ride} />
          </div>
          {live && (
            <p className="mt-5 text-sm text-slate-600">
              {t('This page keeps itself up to date. Time is sped up in the demo: a whole ride plays in about {n} seconds.', { n: Math.round(ride.simulatedSeconds / 10) * 10 })}
            </p>
          )}
        </section>

        {arrivedToDonate && canBookRides(user.role) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-green-300 bg-green-50 px-6 py-4">
            <p className="text-green-900">
              <strong>{t('Done donating?')}</strong> {t('The ride home is free too.')}
            </p>
            <ButtonLink to={isDonor ? '/rides/new' : `/rides/new?donor=${ride.donor?.id ?? ''}`}>{t('Book the ride home')}</ButtonLink>
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card title={t('The trip')}>
            <TripRoute toCentre={toCentre} doorstep={doorstep} centre={ride.centre} />
            <div className="mt-5 border-t border-slate-200 pt-4">
              <Facts
                rows={[
                  [t('Pickup'), formatDateTime(ride.pickupAt)],
                  [t('Ride'), t('{vehicle}, {company} (simulated)', { vehicle: t(ride.partner.vehicleLabel), company: ride.partner.name })],
                  [t('Distance'), t('{km}, about {n} minutes', { km: ltr(kilometres(ride.distanceKm)), n: ride.minutes })],
                  [t('Fare'), ride.status === 'CANCELLED' ? t('Nothing charged') : t('{amount}, paid by PCBB', { amount: ltr(rupees(ride.fareRupees)) })],
                  [t('Booked'), ride.bookedByStaff ? t('{when}, by blood bank staff', { when: formatDateTime(ride.createdAt) }) : formatDateTime(ride.createdAt)],
                ]}
              />
            </div>
          </Card>

          <div className="space-y-6">
            <Card title={t('What the ride company was told')}>
              <ul className="list-disc space-y-1 ps-5 text-sm">
                {ride.sharedWithPartner.map((item) => (
                  <li key={item}>{t(item)}</li>
                ))}
              </ul>
              <p className="mt-3 text-sm text-slate-700">
                {isDonor
                  ? t('Nothing else. The driver is not told the CNIC, the blood group or anything about your health.')
                  : t("Nothing else. The driver is not told the CNIC, the blood group or anything about the donor's health.")}
              </p>
            </Card>

            {ride.can.cancel && (
              <Card title={t('Change of plan?')}>
                {problem && (
                  <div className="mb-3">
                    <Alert>{problem}</Alert>
                  </div>
                )}
                {confirming ? (
                  <div>
                    <p className="font-medium">{t('Cancel this ride?')}</p>
                    <p className="mt-1 text-sm text-slate-700">{ride.driver ? `${t('The driver is told at once.')} ` : ''}{t('Nothing is charged.')}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button type="button" disabled={busy} onClick={cancel}>
                        {busy ? t('Cancelling…') : t('Yes, cancel the ride')}
                      </Button>
                      <Button type="button" variant="secondary" onClick={() => setConfirming(false)}>
                        {t('Keep the ride')}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="text-sm text-slate-700">{t('The ride can be cancelled until the trip starts. Nothing is charged.')}</p>
                    <div className="mt-3">
                      <Button type="button" variant="secondary" onClick={() => setConfirming(true)}>
                        {t('Cancel this ride')}
                      </Button>
                    </div>
                  </>
                )}
              </Card>
            )}
          </div>
        </div>
        <SimulatedRides names={[ride.partner.name]} />
      </div>
    </>
  );
}
