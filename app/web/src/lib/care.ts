// Donor rides and thank-you gifts: what the API sends for them, the words
// the screens use, and who is shown which screen.
//
// The ride companies and the fruit shops are simulated. See
// docs/software-engineering/RIDES-AND-GIFTS.md.
import { msg, t } from './i18n';
import type { Page, Role } from '../api';

// The server enforces permissions. These only decide what to show.
export const canSeeRides = (role: Role) => ['DONOR', 'BANK_STAFF', 'SUPER_ADMIN', 'AUDITOR'].includes(role);
export const canBookRides = (role: Role) => ['DONOR', 'BANK_STAFF', 'SUPER_ADMIN'].includes(role);
export const canSeeGifts = canSeeRides;
export const isPartnerShop = (role: Role) => role === 'PARTNER_SHOP';

// -------------------------------------------------------------------- Rides

export type RideStatus = 'BOOKED' | 'DRIVER_ASSIGNED' | 'ARRIVED' | 'ON_TRIP' | 'COMPLETED' | 'CANCELLED';
export type RideDirection = 'TO_CENTRE' | 'HOME';

export const OPEN_RIDE: RideStatus[] = ['BOOKED', 'DRIVER_ASSIGNED', 'ARRIVED', 'ON_TRIP'];
export const isOpenRide = (status: RideStatus): boolean => OPEN_RIDE.includes(status);

export interface RidePartner {
  id: string;
  /** The company the simulation stands in for. */
  name: string;
  vehicle: 'BIKE' | 'CAR';
  vehicleLabel: string;
  seats?: number;
}

export interface Centre {
  id: string;
  name: string;
  address: string;
}

export interface RideSummary {
  id: string;
  /** For example RIDE-2026-000012. */
  number: string;
  direction: RideDirection;
  centre: Centre;
  partner: RidePartner;
  pickupAt: string;
  status: RideStatus;
  /** What the trip costs the blood bank. The donor pays nothing. */
  fareRupees: number;
  distanceKm: number;
  completedAt: string | null;
  /** Whose ride it is. Sent to staff only. */
  donor: { id: string; fullName: string } | null;
  createdAt: string;
}

export interface RideDetail extends RideSummary {
  /** The donor's end of the trip. Null for roles that may not see addresses. */
  address: string | null;
  minutes: number;
  driver: { name: string; vehicle: string; plate: string } | null;
  events: { status: RideStatus; at: string }[];
  bookedByStaff: boolean;
  cancelledAt: string | null;
  sharedWithPartner: string[];
  /** How long the simulated ride takes to play from start to finish. */
  simulatedSeconds: number;
  can: { cancel: boolean };
}

export interface Allowance {
  allowed: boolean;
  reason: string | null;
}

/** What the booking screen needs to draw itself. */
export interface RideOptions {
  donor: { id: string; fullName: string; city: string; registeredAddress: string };
  centres: (Centre & { city: string })[];
  toCentre: Allowance;
  home: Allowance;
  homeCentreId: string | null;
  earliestDay: string;
  openRide: { id: string; number: string } | null;
  partners: RidePartner[];
  rules: { maxDaysAhead: number };
}

export interface RideQuote {
  partner: string;
  distanceKm: number;
  fareRupees: number;
  minutes: number;
}

export interface RideCounts {
  open: number;
  completedThisMonth: number;
  spentThisMonthRupees: number;
}

export const DIRECTION_LABELS: Record<RideDirection, string> = { TO_CENTRE: msg('To the centre'), HOME: msg('Back home') };

export const RIDE_STATUS_LABELS: Record<RideStatus, string> = {
  BOOKED: msg('Booked'),
  DRIVER_ASSIGNED: msg('Driver on the way'),
  ARRIVED: msg('Driver waiting'),
  ON_TRIP: msg('On the trip'),
  COMPLETED: msg('Finished'),
  CANCELLED: msg('Cancelled'),
};

/** The one line at the top of a ride's page: what is happening right now. */
export function rideHeadline(ride: Pick<RideDetail, 'status' | 'direction' | 'pickupAt'>, now: number = Date.now()): string {
  const toCentre = ride.direction === 'TO_CENTRE';
  switch (ride.status) {
    case 'BOOKED':
      // More than two minutes away means it was booked for later.
      return new Date(ride.pickupAt).getTime() - now > 2 * 60 * 1000 ? t('Your ride is booked') : t('Finding you a driver');
    case 'DRIVER_ASSIGNED':
      return t('Your driver is on the way');
    case 'ARRIVED':
      return toCentre ? t('Your driver is waiting outside') : t('Your driver is waiting at the entrance');
    case 'ON_TRIP':
      return toCentre ? t('On the way to the centre') : t('On the way home');
    case 'COMPLETED':
      return toCentre ? t('You have arrived at the centre') : t('You are home');
    case 'CANCELLED':
      return t('This ride was cancelled');
  }
}

// -------------------------------------------------------------------- Gifts

export type GiftState = 'READY' | 'COLLECTED' | 'EXPIRED';

export interface Gift {
  id: string;
  /** For example GIFT-2026-000031. This is not the code. */
  number: string;
  label: string;
  valueRupees: number;
  state: GiftState;
  issuedAt: string;
  expiresOn: string;
  daysLeft: number | null;
  collectedAt: string | null;
  collectedAtShop: string | null;
  /** The code that collects the gift. Sent to the donor who owns it, while it can still be used. */
  code?: string;
  /** Whose gift it is. Sent to staff only. */
  donor?: { id: string; fullName: string };
}

export interface Shop {
  id: string;
  name: string;
  area: string;
  city: string;
  address: string;
}

export interface GiftList extends Page<Gift> {
  shops: Shop[];
  gift: { label: string; valueRupees: number; validDays: number };
}

export interface GiftCounts {
  ready: number;
  expired: number;
  collected: number;
  collectedThisMonth: number;
  valueThisMonthRupees: number;
  shops: number;
}

export const GIFT_STATE_LABELS: Record<GiftState, string> = { READY: msg('Ready to collect'), COLLECTED: msg('Collected'), EXPIRED: msg('Expired') };

/** What a partner shop's till shows when it opens. */
export interface Till {
  shop: Shop;
  gift: { label: string; valueRupees: number };
  handedOverToday: number;
  recent: { number: string; at: string }[];
}

export interface CheckedGift {
  number: string;
  label: string;
  valueRupees: number;
  expiresOn: string;
}

/** The gift a donation earned, as staff are told when they record it. */
export interface IssuedGift {
  number: string;
  label: string;
  valueRupees: number;
  expiresOn: string;
  /** Shown to staff once, and only for a donor who has no online account. */
  code: string | null;
}

// ------------------------------------------------------------------- Words

/** Rs 1,250 */
export const rupees = (amount: number): string => `Rs ${amount.toLocaleString('en-GB')}`;

/** 6.4 km */
export const kilometres = (km: number): string => `${km.toFixed(1)} km`;

/** 1 day, 2 days. */
export const days = (count: number): string => (count === 1 ? t('1 day') : t('{n} days', { n: count }));
