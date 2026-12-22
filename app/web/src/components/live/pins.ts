// What the live map draws, as one flat list. Kept apart from LiveMap.tsx so
// that building the list does not pull in the map library.
import { t } from '../../lib/i18n';
import type { LivePerson, LivePlace, LiveRide, Point } from '../../lib/live';

export interface MapPin {
  key: string;
  kind: 'hospital' | 'centre' | 'donor' | 'requester' | 'driver';
  label: string;
  point: Point;
  me?: boolean;
  stale?: boolean;
}

/** Everything on the map as one list of pins. */
export function pinsOf(places: LivePlace[], people: LivePerson[], rides: LiveRide[]): MapPin[] {
  return [
    ...places.map((place): MapPin => ({ key: `place-${place.name}`, kind: place.kind === 'HOSPITAL' ? 'hospital' : 'centre', label: place.name, point: place.point })),
    ...people.map((person): MapPin => ({ key: person.key, kind: person.kind === 'DONOR' ? 'donor' : 'requester', label: person.label === 'You' ? t('You') : person.label, point: person.point, me: person.isMe, stale: person.stale })),
    ...rides.filter((ride) => ride.driverPoint).map((ride): MapPin => ({ key: `ride-${ride.id}`, kind: 'driver', label: t('{company} driver', { company: ride.partner.name }), point: ride.driverPoint! })),
  ];
}
