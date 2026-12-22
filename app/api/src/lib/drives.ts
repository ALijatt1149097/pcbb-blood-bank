// Blood drives: a day on which the blood bank's team collects blood at a
// university, a company or another host.
//
// This file holds what the routes share: the rules, and how a drive is
// described to each kind of reader. There are three descriptions, and each
// adds to the one before it:
//
//   public   what anyone may read: the organisation, the place, the time and
//            how many places are left. Nothing about any person.
//   host     the same, plus what the blood bank answered and how many people
//            signed up. For the person who proposed the drive.
//   staff    the same, plus who proposed it and the list of donors signed up.
import type { BloodDrive, DriveStatus, Prisma, Role } from '@prisma/client';
import { centreById } from './centres.js';
import { bankToday, dayString } from './dates.js';
import { cityPoint } from './geo.js';
import { decrypt, encrypt } from './pii.js';

// ------------------------------------------------------------------- Rules
//
// The numbers a drive is held to, in one place. Change them here.

/** A drive must be asked for at least this many days ahead, so a team and supplies can be planned. */
export const DRIVE_MIN_DAYS_AHEAD = 7;
/** And no further ahead than this. */
export const DRIVE_MAX_DAYS_AHEAD = 120;
export const DRIVE_MIN_DONORS = 10;
export const DRIVE_MAX_DONORS = 500;
/** A drive runs inside these hours, and lasts at least DRIVE_MIN_HOURS. */
export const DRIVE_EARLIEST = '08:00';
export const DRIVE_LATEST = '20:00';
export const DRIVE_MIN_HOURS = 2;
/** How many proposals one account may have waiting for an answer at a time. */
export const MAX_OPEN_PROPOSALS = 3;

export const ORGANISATION_TYPES = ['UNIVERSITY', 'COMPANY', 'COMMUNITY', 'OTHER'] as const;
export type OrganisationType = (typeof ORGANISATION_TYPES)[number];

export const SIGNUP_STATUSES = ['SIGNED_UP', 'CANCELLED', 'ATTENDED', 'NO_SHOW'] as const;
export type SignupStatus = (typeof SIGNUP_STATUSES)[number];
/** A place that is taken: the donor signed up and did not cancel. */
export const HOLDS_A_PLACE: SignupStatus[] = ['SIGNED_UP', 'ATTENDED', 'NO_SHOW'];

export const driveRules = {
  minDaysAhead: DRIVE_MIN_DAYS_AHEAD,
  maxDaysAhead: DRIVE_MAX_DAYS_AHEAD,
  minDonors: DRIVE_MIN_DONORS,
  maxDonors: DRIVE_MAX_DONORS,
  earliest: DRIVE_EARLIEST,
  latest: DRIVE_LATEST,
  minHours: DRIVE_MIN_HOURS,
  maxOpenProposals: MAX_OPEN_PROPOSALS,
};

/** 09:30 becomes 570, the minutes since midnight. */
export const minutesOf = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

// ------------------------------------------------------------ Who sees what

/** May approve, decline, cancel and complete drives, and mark who came. */
export const runsDrives = (role: Role): boolean => role === 'SUPER_ADMIN' || role === 'BANK_STAFF';
/** May read every drive, with the list of donors signed up. */
export const readsDrives = (role: Role): boolean => runsDrives(role) || role === 'AUDITOR';

/** The drive number, for example DRV-2026-0007. */
export const driveNumberOf = (drive: { serial: number; createdAt: Date }): string =>
  `DRV-${drive.createdAt.getUTCFullYear()}-${String(drive.serial).padStart(4, '0')}`;

const PHONE_LABEL = 'drive.contactPhone';
export const sealContactPhone = (phone: string): string => encrypt(phone, PHONE_LABEL);
const openContactPhone = (stored: string): string => decrypt(stored, PHONE_LABEL);

// ---------------------------------------------------------- What is counted

/** The drive with the number of places taken, as the lists load it. */
export const driveInclude = {
  _count: { select: { signups: { where: { status: { in: HOLDS_A_PLACE } } } } },
} satisfies Prisma.BloodDriveInclude;

type DriveWithCount = BloodDrive & { _count: { signups: number } };

/** Drives people can still sign up for: approved, and today or later. */
export const openForSignup = (today: Date = bankToday()): Prisma.BloodDriveWhereInput => ({ status: 'APPROVED', day: { gte: today } });

// --------------------------------------------------------------- What goes out

/** What anyone may read about a drive. No person is named in it. */
export function drivePublic(drive: DriveWithCount, today: Date = bankToday()) {
  const centre = centreById(drive.centreId);
  const point = cityPoint(drive.city);
  const taken = drive._count.signups;
  return {
    id: drive.id,
    number: driveNumberOf(drive),
    organisation: drive.organisation,
    organisationType: drive.organisationType,
    city: drive.city,
    venue: drive.venue,
    day: dayString(drive.day)!,
    startTime: drive.startTime,
    endTime: drive.endTime,
    status: drive.status,
    capacity: drive.capacity,
    signedUp: taken,
    placesLeft: drive.capacity === null ? null : Math.max(0, drive.capacity - taken),
    /** True while a donor can still take a place. */
    open: drive.status === 'APPROVED' && drive.day >= today && drive.capacity !== null && taken < drive.capacity,
    centre: centre ? { id: centre.id, name: centre.name, city: centre.city } : null,
    latitude: point?.latitude ?? null,
    longitude: point?.longitude ?? null,
  };
}

/** The same, plus what its host may know. */
export function driveForHost(drive: DriveWithCount, today: Date = bankToday()) {
  return {
    ...drivePublic(drive, today),
    expectedDonors: drive.expectedDonors,
    notes: drive.notes,
    decisionNote: drive.decisionNote,
    decidedAt: drive.decidedAt,
    bagsCollected: drive.bagsCollected,
    createdAt: drive.createdAt,
  };
}

type DriveForStaff = DriveWithCount & {
  proposedBy: { fullName: string; email: string; role: Role };
  decidedBy: { fullName: string } | null;
  signups: { id: string; status: string; createdAt: Date; donor: { id: string; fullName: string; bloodGroup: string | null } }[];
};

/**
 * Everything, for the blood bank. `fullContact` decides whether the host's
 * phone number is included: the people who arrange the drive need it, an
 * auditor reading the record does not.
 */
export function driveForStaff(drive: DriveForStaff, fullContact: boolean, today: Date = bankToday()) {
  return {
    ...driveForHost(drive, today),
    proposedBy: {
      fullName: drive.proposedBy.fullName,
      email: fullContact ? drive.proposedBy.email : null,
      role: drive.proposedBy.role,
      phone: fullContact && drive.contactPhoneEnc ? openContactPhone(drive.contactPhoneEnc) : null,
    },
    decidedBy: drive.decidedBy?.fullName ?? null,
    signups: drive.signups.map((signup) => ({
      id: signup.id,
      status: signup.status,
      signedUpAt: signup.createdAt,
      donor: { id: signup.donor.id, fullName: signup.donor.fullName, bloodGroup: signup.donor.bloodGroup },
    })),
  };
}

export const staffInclude = {
  ...driveInclude,
  proposedBy: { select: { fullName: true, email: true, role: true } },
  decidedBy: { select: { fullName: true } },
  signups: {
    orderBy: { createdAt: 'asc' },
    select: { id: true, status: true, createdAt: true, donor: { select: { id: true, fullName: true, bloodGroup: true } } },
  },
} satisfies Prisma.BloodDriveInclude;

/** The statuses a drive can still be called off from. */
export const CANCELLABLE: DriveStatus[] = ['PROPOSED', 'APPROVED'];
