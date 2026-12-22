// Appointments: a donor books a visit to a donation centre.
//
// This file holds what the routes share: when the centres are open, which
// time slots a day has, how many people fit into one, and how a visit is
// described to the web app. The centres themselves are in centres.ts.
import type { Appointment, AppointmentStatus, Prisma, Role } from '@prisma/client';
import { centreById } from './centres.js';
import { addDays, BANK_UTC_OFFSET_HOURS, bankToday, dayString } from './dates.js';
import { decrypt, maskCnic } from './pii.js';
import { prisma } from './prisma.js';

// ------------------------------------------------------------ Opening hours
//
// Every centre keeps the same hours: Monday to Saturday, 9 in the morning to
// 5 in the afternoon, closed on Sunday. On Friday nobody is booked between
// 12:30 and 2, the time of the Friday prayer. A slot is half an hour.
export const OPENS = '09:00';
export const CLOSES = '17:00';
export const SLOT_MINUTES = 30;
export const FRIDAY_BREAK = { from: '12:30', to: '14:00' };
/** How many donors a centre takes in one slot: the number of donation chairs. */
export const PLACES_PER_SLOT = 4;
/** How far ahead a visit can be booked. */
export const BOOK_AHEAD_DAYS = 28;
/** A donor books at least this long before the slot starts. Staff may book up to the last minute. */
export const NOTICE_MINUTES = 60;
/**
 * A donor who missed this many visits within MISSED_WINDOW_DAYS can no
 * longer book online, so that a few people cannot hold chairs they do not
 * use. Staff can still book for them at the counter or on the phone.
 */
export const MAX_MISSED = 3;
export const MISSED_WINDOW_DAYS = 90;

const minutesOf = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const timeOf = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** The slots of one day, as start times ("09:00", "09:30", ...). None on a Sunday. */
export function slotsOn(day: Date): string[] {
  const weekday = day.getUTCDay(); // 0 is Sunday, 5 is Friday
  if (weekday === 0) return [];
  const slots: string[] = [];
  for (let at = minutesOf(OPENS); at + SLOT_MINUTES <= minutesOf(CLOSES); at += SLOT_MINUTES) {
    const inBreak = weekday === 5 && at >= minutesOf(FRIDAY_BREAK.from) && at < minutesOf(FRIDAY_BREAK.to);
    if (!inBreak) slots.push(timeOf(at));
  }
  return slots;
}

/** The moment a slot starts. `day` is a calendar day, `slot` a time on the blood bank's clock. */
export const slotStart = (day: Date, slot: string): Date =>
  new Date(day.getTime() + (minutesOf(slot) - BANK_UTC_OFFSET_HOURS * 60) * 60 * 1000);

/** The time a slot ends, for example 10:30 gives 11:00. */
export const slotEnd = (slot: string): string => timeOf(minutesOf(slot) + SLOT_MINUTES);

/**
 * Whether a slot can no longer be booked at this moment. A donor books at
 * least an hour ahead, so the centre knows who is coming. Staff can add
 * someone until the slot is over: the person may be standing at the counter.
 */
export function slotClosed(byStaff: boolean, day: Date, slot: string, now: Date = new Date()): boolean {
  const start = slotStart(day, slot).getTime();
  return byStaff ? start + SLOT_MINUTES * 60 * 1000 <= now.getTime() : start - NOTICE_MINUTES * 60 * 1000 < now.getTime();
}

/** The last day that can be booked today. */
export const lastBookableDay = (today: Date = bankToday()): Date => addDays(today, BOOK_AHEAD_DAYS);

// --------------------------------------------------------------- The visit

/** A visit that is still ahead of the donor. The rest are finished, one way or another. */
export const OPEN_VISIT: AppointmentStatus[] = ['BOOKED', 'ARRIVED'];

/** The appointment number, for example APT-2026-000012. */
export const appointmentNumberOf = (row: { serial: number; createdAt: Date }): string =>
  `APT-${row.createdAt.getUTCFullYear()}-${String(row.serial).padStart(6, '0')}`;

const isDesk = (role: Role): boolean => role === 'SUPER_ADMIN' || role === 'BANK_STAFF';

type VisitRow = Appointment & { donor?: { id: string; fullName: string; bloodGroup: string | null; city: string; cnicEnc: string; userId: string | null } };

/**
 * One visit, for the person asking. `can` lists what that person may do
 * with it right now, so the screen shows exactly the buttons that will
 * work. The routes check again when a button is pressed.
 *
 * The donor's name is sent to staff only. A donor who asks about their own
 * visit already knows who they are.
 */
export function visitView(row: VisitRow, viewer: { id: string; role: Role }, now: Date = new Date()) {
  const centre = centreById(row.centreId);
  const desk = isDesk(viewer.role);
  const own = row.donor ? row.donor.userId === viewer.id : false;
  const today = bankToday(now);
  const isToday = row.day.getTime() === today.getTime();
  return {
    id: row.id,
    number: appointmentNumberOf(row),
    centre: centre ?? { id: row.centreId, name: row.centreId, city: '', address: '' },
    day: dayString(row.day)!,
    slot: row.slot,
    slotEnds: slotEnd(row.slot),
    /** The exact moment, for a calendar entry. */
    startsAt: slotStart(row.day, row.slot),
    status: row.status,
    bookedByStaff: row.bookedById !== null && row.donor !== undefined && row.bookedById !== row.donor.userId,
    arrivedAt: row.arrivedAt,
    checkedInWith: row.checkedInWith,
    closedNote: row.closedNote,
    createdAt: row.createdAt,
    donor:
      row.donor && viewer.role !== 'DONOR'
        ? {
            id: row.donor.id,
            fullName: row.donor.fullName,
            bloodGroup: row.donor.bloodGroup,
            city: row.donor.city,
            // Two donors can share a name. The masked CNIC tells them apart.
            cnic: maskCnic(decrypt(row.donor.cnicEnc, 'donor.cnic')),
          }
        : null,
    can: {
      cancel: (desk || own) && row.status === 'BOOKED',
      move: (desk || own) && row.status === 'BOOKED',
      arrive: desk && row.status === 'BOOKED' && isToday,
      undoArrive: desk && row.status === 'ARRIVED' && isToday,
      defer: desk && row.status === 'ARRIVED',
    },
  };
}

export const visitInclude = {
  donor: { select: { id: true, fullName: true, bloodGroup: true, city: true, cnicEnc: true, userId: true } },
} satisfies Prisma.AppointmentInclude;

// ------------------------------------------------- Keeping visits up to date
//
// Nobody presses a button to say "this donor gave blood at their booked
// visit" or "this donor did not come". The records already say it:
//
//   a donation on record for that donor on that day  ->  DONATED
//   the day is over, never checked in                ->  MISSED
//   the day is over, checked in, no donation         ->  DEFERRED
//
// So, like a bag's expiry, it is worked out from the facts when someone
// looks, and there is no nightly job that could fail. The donation record
// always wins: if staff type in a donation a few days late, a visit that
// was already marked as missed becomes DONATED.

/** How many days back a late donation record can still correct a visit. */
const LATE_RECORD_DAYS = 7;

export async function settleVisits(now: Date = new Date()): Promise<void> {
  const today = bankToday(now);
  const candidates = await prisma.appointment.findMany({
    where: {
      donationId: null,
      status: { in: ['BOOKED', 'ARRIVED', 'MISSED', 'DEFERRED'] },
      day: { gte: addDays(today, -LATE_RECORD_DAYS), lte: today },
    },
    select: { id: true, donorId: true, day: true },
  });
  if (candidates.length > 0) {
    const donations = await prisma.donation.findMany({
      where: {
        appointment: null,
        OR: candidates.map((visit) => ({ donorId: visit.donorId, donatedAt: visit.day })),
        // Blood given at a hospital for a public appeal was not given at this visit.
        // (A donation with a bag was taken at a centre, whatever it is linked to.)
        AND: [{ OR: [{ appealOfferId: null }, { unit: { isNot: null } }] }],
      },
      select: { id: true, donorId: true, donatedAt: true },
    });
    const given = new Map(donations.map((donation) => [`${donation.donorId} ${donation.donatedAt.getTime()}`, donation.id]));
    for (const visit of candidates) {
      const donationId = given.get(`${visit.donorId} ${visit.day.getTime()}`);
      if (!donationId) continue;
      // "Only if it is still without a donation": when two requests settle
      // the same visit at once, the second one changes nothing.
      await prisma.appointment
        .updateMany({
          where: { id: visit.id, donationId: null },
          data: { status: 'DONATED', donationId, openFor: null, closedAt: now, closedNote: null },
        })
        .catch(() => undefined);
    }
  }
  await prisma.appointment.updateMany({
    where: { status: 'BOOKED', day: { lt: today } },
    data: { status: 'MISSED', openFor: null, closedAt: now },
  });
  await prisma.appointment.updateMany({
    where: { status: 'ARRIVED', day: { lt: today } },
    data: { status: 'DEFERRED', openFor: null, closedAt: now, closedNote: 'No donation was recorded that day' },
  });
}

// --------------------------------------------------------------- Free places

/** How many places are taken in each slot of a centre, for the days asked about. Keyed "2026-12-24 10:30". */
export async function takenPlaces(centreId: string, from: Date, to: Date): Promise<Map<string, number>> {
  const rows = await prisma.appointment.groupBy({
    by: ['day', 'slot'],
    where: { centreId, day: { gte: from, lte: to }, place: { not: null } },
    _count: { _all: true },
  });
  return new Map(rows.map((row) => [`${dayString(row.day)} ${row.slot}`, row._count._all]));
}

/** The lowest free chair in one slot, or null when the slot is full. */
export async function freePlace(centreId: string, day: Date, slot: string): Promise<number | null> {
  const taken = await prisma.appointment.findMany({ where: { centreId, day, slot, place: { not: null } }, select: { place: true } });
  const used = new Set(taken.map((row) => row.place));
  for (let place = 1; place <= PLACES_PER_SLOT; place++) {
    if (!used.has(place)) return place;
  }
  return null;
}

/** How many visits the donor missed lately. See MAX_MISSED. */
export const recentlyMissed = (donorId: string, today: Date = bankToday()): Promise<number> =>
  prisma.appointment.count({ where: { donorId, status: 'MISSED', day: { gte: addDays(today, -MISSED_WINDOW_DAYS) } } });
