// Demo data for appointments, called by seed.ts.
//
// It gives the demo a diary to show on day one: two weeks of booked visits
// at every centre (more in the next days, fewer further out, as in real
// life), and two weeks of history: visits that ended in a donation, a few
// that were missed or cancelled, and one where the donor came but could not
// give. The demo donor gets a visit to look forward to, a visit that was
// kept, and a donor card that was scanned at it.
//
// All of it is made up. It is added once, to a database that has no
// appointments at all, and never changes what is already there.
import type { AppointmentStatus, PrismaClient } from '@prisma/client';
import { PLACES_PER_SLOT, slotsOn, slotStart } from './lib/appointments.js';
import { CENTRES, centresIn } from './lib/centres.js';
import { addDays, bankToday, dayString } from './lib/dates.js';
import { newCardId } from './lib/donorCard.js';
import type { Citizen } from './lib/nadra.js';
import { cnicFingerprint } from './lib/pii.js';
import { eligibility } from './lib/rules.js';

const MINUTE_MS = 60 * 1000;
/** How far back and ahead the demo diary reaches. */
const DAYS_BACK = 14;
const DAYS_AHEAD = 13;
/** Booked visits per day at each centre, on the first day. The busier cities get more. */
const BUSY: Record<string, number> = { LHE: 6, KHI: 5, ISB: 4 };
const QUIET = 2;

interface Row {
  donorId: string;
  centreId: string;
  day: Date;
  slot: string;
  place: number | null;
  openFor?: string;
  status: AppointmentStatus;
  bookedById: string;
  arrivedAt?: Date;
  checkedInById?: string;
  checkedInWith?: string;
  donationId?: string;
  closedAt?: Date;
  closedNote?: string;
  createdAt: Date;
}

/**
 * Hands out chairs. A centre has PLACES_PER_SLOT chairs in every slot, and
 * the database refuses two visits on the same chair, so the seed keeps count
 * the way the API does.
 */
function seating() {
  const taken = new Map<string, number>();
  /** The slot nearest to `wanted` (a position in the day's list of slots) that still has a chair. */
  return (centreId: string, day: Date, wanted: number): { slot: string; place: number } | null => {
    const slots = slotsOn(day);
    for (let step = 0; step < slots.length; step += 1) {
      const slot = slots[(wanted + step) % slots.length]!;
      const key = `${centreId} ${dayString(day)} ${slot}`;
      const used = taken.get(key) ?? 0;
      if (used < PLACES_PER_SLOT) {
        taken.set(key, used + 1);
        return { slot, place: used + 1 };
      }
    }
    return null; // closed that day, or full
  };
}

export async function seedVisits(prisma: PrismaClient, citizens: Citizen[], demoCitizen?: Citizen): Promise<{ visits: number }> {
  if ((await prisma.appointment.count()) > 0) return { visits: 0 };

  const bank = await prisma.user.findUniqueOrThrow({ where: { email: 'bank@pcbb.test' } });
  const today = bankToday();
  const now = new Date();
  const seat = seating();
  const rows: Row[] = [];
  const centreFor = (city: string, n: number) => centresIn(city)[0] ?? CENTRES[n % CENTRES.length]!;
  const bookedOn = (day: Date, n: number) => new Date(addDays(day, -(2 + (n % 6))).getTime() + (9 + (n % 9)) * 60 * MINUTE_MS);

  // ---- Behind us: donations of the last two weeks were visits that were kept.
  const given = await prisma.donation.findMany({
    where: { donatedAt: { gte: addDays(today, -DAYS_BACK), lte: today }, appointment: null },
    select: { id: true, donatedAt: true, donor: { select: { id: true, city: true, userId: true } } },
    orderBy: [{ donatedAt: 'asc' }, { serial: 'asc' }],
  });
  const busyDonors = new Set<string>();
  given.forEach((donation, n) => {
    const centre = centreFor(donation.donor.city, n);
    const chair = seat(centre.id, donation.donatedAt, n * 3);
    if (!chair) return; // given on a Sunday, at a blood camp perhaps: no visit to show
    const arrivedAt = new Date(slotStart(donation.donatedAt, chair.slot).getTime() - (2 + (n % 9)) * MINUTE_MS);
    // Today's donors came this morning, whatever the hour of the seed: nobody arrives in the future.
    const cameAt = arrivedAt > now ? new Date(now.getTime() - (20 + n) * MINUTE_MS) : arrivedAt;
    rows.push({
      donorId: donation.donor.id, centreId: centre.id, day: donation.donatedAt, ...chair, status: 'DONATED',
      bookedById: donation.donor.userId ?? bank.id, arrivedAt: cameAt, checkedInById: bank.id,
      // Only a donor with an account has a card to show.
      checkedInWith: donation.donor.userId ? 'CARD' : 'MANUAL',
      donationId: donation.id, closedAt: new Date(cameAt.getTime() + 45 * MINUTE_MS), createdAt: bookedOn(donation.donatedAt, n),
    });
    busyDonors.add(donation.donor.id);
  });

  // Donors who may give blood on any day of the diary, city by city. Whoever
  // is allowed on its first day is allowed on all the later ones too.
  const donors = await prisma.donor.findMany({
    where: { cnicHash: { in: citizens.map((citizen) => cnicFingerprint(citizen.cnic)) }, bloodGroup: { not: null } },
    select: { id: true, cnicHash: true, city: true, userId: true, lastDonationAt: true },
  });
  const donorOf = new Map(donors.map((donor) => [donor.cnicHash, donor]));
  const waiting = new Map<string, typeof donors>();
  for (const citizen of citizens) {
    const donor = donorOf.get(cnicFingerprint(citizen.cnic));
    if (!donor || busyDonors.has(donor.id)) continue;
    const firstDay = eligibility(citizen.dateOfBirth, donor.lastDonationAt, addDays(today, -DAYS_BACK)).eligible;
    const lastDay = eligibility(citizen.dateOfBirth, donor.lastDonationAt, addDays(today, DAYS_AHEAD)).eligible;
    if (!firstDay || !lastDay) continue;
    const centre = centresIn(donor.city)[0];
    if (centre) waiting.set(centre.id, [...(waiting.get(centre.id) ?? []), donor]);
  }
  const nextDonor = (centreId: string) => waiting.get(centreId)?.shift();

  // ---- Behind us, too: a few visits that did not end in a donation.
  const unkept: { daysAgo: number; centreId: string; status: AppointmentStatus; at: number }[] = [
    { daysAgo: 9, centreId: 'LHE', status: 'MISSED', at: 3 },
    { daysAgo: 6, centreId: 'KHI', status: 'CANCELLED', at: 5 },
    { daysAgo: 5, centreId: 'LHE', status: 'DEFERRED', at: 8 },
    { daysAgo: 3, centreId: 'ISB', status: 'MISSED', at: 2 },
    { daysAgo: 2, centreId: 'LHE', status: 'CANCELLED', at: 10 },
    { daysAgo: 1, centreId: 'KHI', status: 'MISSED', at: 6 },
  ];
  unkept.forEach((plan, n) => {
    // On a Sunday the centres are closed, so the visit was the day before.
    const planned = addDays(today, -plan.daysAgo);
    const day = slotsOn(planned).length > 0 ? planned : addDays(planned, -1);
    const chair = seat(plan.centreId, day, plan.at);
    const donor = chair && nextDonor(plan.centreId);
    if (!chair || !donor) return;
    const start = slotStart(day, chair.slot);
    const base = { donorId: donor.id, centreId: plan.centreId, day, slot: chair.slot, bookedById: donor.userId ?? bank.id, createdAt: bookedOn(day, n) };
    if (plan.status === 'CANCELLED') {
      // A cancelled visit gives its chair back, so it holds no place.
      rows.push({ ...base, place: null, status: 'CANCELLED', closedAt: new Date(start.getTime() - 20 * 60 * MINUTE_MS) });
    } else if (plan.status === 'DEFERRED') {
      rows.push({
        ...base, place: chair.place, status: 'DEFERRED', arrivedAt: new Date(start.getTime() - 4 * MINUTE_MS), checkedInById: bank.id,
        checkedInWith: 'MANUAL', closedAt: new Date(start.getTime() + 15 * MINUTE_MS),
      });
    } else {
      rows.push({ ...base, place: chair.place, status: 'MISSED', closedAt: addDays(day, 1) });
    }
  });

  // ---- Ahead of us: booked visits, thinning out the further away the day is.
  for (let n = 0; n <= DAYS_AHEAD; n += 1) {
    const day = addDays(today, n);
    for (const centre of CENTRES) {
      const howMany = Math.max(0, (BUSY[centre.id] ?? QUIET) - Math.floor(n / 2));
      for (let k = 0; k < howMany; k += 1) {
        // Spread over the day, a little differently each day.
        const chair = seat(centre.id, day, k * 3 + n);
        const donor = chair && nextDonor(centre.id);
        if (!chair || !donor) break;
        rows.push({
          donorId: donor.id, centreId: centre.id, day, ...chair, openFor: donor.id, status: 'BOOKED',
          bookedById: donor.userId ?? bank.id, createdAt: bookedOn(day > today ? today : day, k + n),
        });
      }
    }
  }

  // ---- The demo donor: one visit kept, one to look forward to, and a card.
  const demo = demoCitizen ? await prisma.donor.findUnique({ where: { cnicHash: cnicFingerprint(demoCitizen.cnic) } }) : null;
  if (demo?.userId && demoCitizen) {
    const centre = centreFor(demo.city, 0);
    const alreadyIn = rows.some((row) => row.donorId === demo.id);
    // Their latest donation that was given on an open day becomes a kept visit, checked in by card.
    const earlier = await prisma.donation.findMany({ where: { donorId: demo.id, appointment: null }, orderBy: { donatedAt: 'desc' } });
    const kept = alreadyIn ? undefined : earlier.find((donation) => slotsOn(donation.donatedAt).length > 0);
    const keptChair = kept && seat(centre.id, kept.donatedAt, 2);
    if (kept && keptChair) {
      const arrivedAt = new Date(slotStart(kept.donatedAt, keptChair.slot).getTime() - 6 * MINUTE_MS);
      rows.push({
        donorId: demo.id, centreId: centre.id, day: kept.donatedAt, ...keptChair, status: 'DONATED', bookedById: demo.userId, arrivedAt,
        checkedInById: bank.id, checkedInWith: 'CARD', donationId: kept.id, closedAt: new Date(arrivedAt.getTime() + 45 * MINUTE_MS),
        createdAt: bookedOn(kept.donatedAt, 1),
      });
      if ((await prisma.donorCard.count({ where: { donorId: demo.id } })) === 0) {
        await prisma.donorCard.create({
          data: { id: newCardId(), donorId: demo.id, currentFor: demo.id, issuedAt: addDays(kept.donatedAt, -30), lastScannedAt: arrivedAt },
        });
      }
    }
    // The first open day from the day after tomorrow on which they may give blood.
    for (let n = 2; n <= DAYS_AHEAD && !alreadyIn; n += 1) {
      const day = addDays(today, n);
      if (!eligibility(demoCitizen.dateOfBirth, demo.lastDonationAt, day).eligible) continue;
      const chair = seat(centre.id, day, 3); // half past ten
      if (!chair) continue;
      rows.push({ donorId: demo.id, centreId: centre.id, day, ...chair, openFor: demo.id, status: 'BOOKED', bookedById: demo.userId, createdAt: now });
      break;
    }
  }

  // Oldest first, so the appointment numbers rise with the dates they were booked on.
  rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  return { visits: (await prisma.appointment.createMany({ data: rows })).count };
}
