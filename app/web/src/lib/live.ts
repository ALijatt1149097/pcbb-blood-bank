// The live map of a blood appeal: the shapes the API sends, and the small
// sums the screen does with them.
import type { RidePartner, RideQuote, RideStatus } from './care';
import { ltr } from './compatibility';
import { t } from './i18n';

export interface Point {
  latitude: number;
  longitude: number;
}

export interface LivePlace {
  kind: 'HOSPITAL' | 'CENTRE';
  name: string;
  address: string;
  point: Point;
  /** The demo's hospitals and centres are made up, so their spots are only roughly right. */
  approximate: boolean;
}

export interface LivePerson {
  key: string;
  kind: 'REQUESTER' | 'DONOR';
  label: string;
  isMe: boolean;
  offerId: string | null;
  point: Point;
  /** How sure the device is, as a radius in metres. */
  accuracy: number | null;
  updatedAt: string;
  /** No news for a while: drawn faded, as "last seen". */
  stale: boolean;
}

export interface LiveRide {
  id: string;
  number: string;
  offerId: string;
  donorName: string;
  partner: { id: string; name: string; vehicleLabel: string };
  status: RideStatus;
  driver: { name: string; vehicle: string; plate: string } | null;
  driverPoint: Point | null;
  fareRupees: number;
  distanceKm: number;
  bookedByMe: boolean;
  can: { cancel: boolean };
}

export interface LiveDonor {
  offerId: string;
  name: string;
  sharing: boolean;
  rideOk: boolean;
  canSendRide: boolean;
  whyNot: string | null;
  rideOptions: RideQuote[];
}

export interface LiveView {
  appeal: { id: string; number: string; hospitalName: string; city: string };
  /** False once the appeal is over: nothing is shown and nothing is accepted. */
  live: boolean;
  me: {
    role: 'OWNER' | 'DONOR' | 'STAFF';
    sharing: boolean;
    rideOk: boolean;
    canShare: boolean;
    offerId: string | null;
    canBookRide?: boolean;
    whyNoRide?: string | null;
    rideOptions?: RideQuote[];
  };
  places: LivePlace[];
  people: LivePerson[];
  rides: LiveRide[];
  donors: LiveDonor[];
  partners: RidePartner[];
  rules: { staleSeconds: number; forgetMinutes: number; ridePositionMinutes: number };
}

/** The distance between two points over the ground, in kilometres. */
export function distanceKm(a: Point, b: Point): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = radians(b.latitude - a.latitude);
  const dLon = radians(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** "850 m" or "3.2 km". */
export const distanceText = (km: number): string => ltr(km < 1 ? `${Math.max(10, Math.round(km * 100) * 10)} m` : `${km.toFixed(1)} km`);

/** "just now", "20 seconds ago", "3 minutes ago". */
export function secondsAgo(value: string, now: number = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - new Date(value).getTime()) / 1000));
  if (seconds < 10) return t('just now');
  if (seconds < 60) return t('{n} seconds ago', { n: Math.round(seconds / 10) * 10 });
  const minutes = Math.round(seconds / 60);
  return minutes === 1 ? t('1 minute ago') : t('{n} minutes ago', { n: minutes });
}

/** Where the map pictures come from. The only other website this app ever contacts. */
export const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

const MAP_OK_KEY = 'pcbb.streetMapOk';
/** Has this person agreed, on this device, to load map pictures from OpenStreetMap? */
export const streetMapAllowed = (): boolean => {
  try {
    return window.localStorage.getItem(MAP_OK_KEY) === 'yes';
  } catch {
    return false;
  }
};
export const allowStreetMap = (): void => {
  try {
    window.localStorage.setItem(MAP_OK_KEY, 'yes');
  } catch {
    // Private browsing: the choice lasts for this visit only.
  }
};
