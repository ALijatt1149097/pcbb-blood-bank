// Demo data for emergency alerts, the family circle and thalassaemia care
// plans, called by seed.ts.
//
// It gives the demo something to show on day one: donors who joined the
// regular donor programme, thalassaemia patients with a panel of donors
// behind them, an alert that is asking donors right now, one that has
// finished, and a family circle for the demo donor. All of it is made up.
// Like the rest of the seed it is added once and never changes what is
// already there.
//
// The donors are picked with the same functions the app uses (findDonors,
// sendAlert), so the demo can never show a match that the rules would refuse.
import type { PrismaClient } from '@prisma/client';
import { needOfRequest, sendAlert } from './lib/alerts.js';
import type { BloodGroup } from './lib/compatibility.js';
import { addDays, bankToday } from './lib/dates.js';
import { citiesNear, findDonors } from './lib/donorMatch.js';
import type { Citizen } from './lib/nadra.js';
import { cnicFingerprint, encrypt } from './lib/pii.js';
import { usable } from './lib/stock.js';

const HOUR_MS = 3600 * 1000;
const MINUTE_MS = 60 * 1000;

/** A thalassaemia patient for the demo, and how full their panel of donors is. */
interface DemoPlan {
  hospital: string;
  patientRef: string;
  bloodGroup: BloodGroup;
  units: number;
  intervalDays: number;
  /** Days from today to the next transfusion. */
  nextInDays: number;
  visitsDone: number;
  /** Donors who said yes, who were asked and have not answered, and who said no. */
  active: number;
  invited?: number;
  declined?: number;
  paused?: boolean;
  notes?: string;
}

const DEMO_PLANS: DemoPlan[] = [
  { hospital: 'City General Hospital', patientRef: 'MR-2019-00311', bloodGroup: 'B+', units: 1, intervalDays: 28, nextInDays: 6, visitsDone: 14, active: 3, invited: 1, notes: 'Day care unit, mornings' },
  { hospital: 'City General Hospital', patientRef: 'MR-2023-00140', bloodGroup: 'A+', units: 1, intervalDays: 28, nextInDays: 3, visitsDone: 5, active: 4 },
  { hospital: 'City General Hospital', patientRef: 'MR-2018-00052', bloodGroup: 'AB+', units: 1, intervalDays: 28, nextInDays: 20, visitsDone: 21, active: 0, paused: true, notes: 'Abroad for treatment, back in spring' },
  { hospital: 'Rehman Medical Centre', patientRef: 'RMC-TH-0192', bloodGroup: 'B+', units: 1, intervalDays: 28, nextInDays: 9, visitsDone: 11, active: 2, declined: 1 },
  { hospital: 'Rehman Medical Centre', patientRef: 'RMC-TH-0207', bloodGroup: 'O+', units: 2, intervalDays: 21, nextInDays: 12, visitsDone: 9, active: 6, invited: 1, declined: 1 },
  { hospital: 'Seaview Teaching Hospital', patientRef: 'STH-T-0457', bloodGroup: 'B+', units: 1, intervalDays: 28, nextInDays: 8, visitsDone: 7, active: 2 },
];

/** The demo donor's family circle. `sameAsDonor` gives that person the donor's own blood group. */
const DEMO_FAMILY: { name: string; relation: string; bloodGroup: BloodGroup | null; sameAsDonor?: boolean }[] = [
  { name: 'Ammi', relation: 'PARENT', bloodGroup: 'A+' },
  { name: 'Abbu', relation: 'PARENT', bloodGroup: null, sameAsDonor: true },
  { name: 'Hamza', relation: 'SIBLING', bloodGroup: 'O-' },
  { name: 'Dadi', relation: 'GRANDPARENT', bloodGroup: null },
  { name: 'Sana', relation: 'SPOUSE', bloodGroup: 'AB+' },
];

/**
 * Who joined the regular donor programme and who switched alerts off: a
 * steady share of the demo donors, the same people on every run.
 */
async function demoPreferences(prisma: PrismaClient, citizens: Citizen[], demoDonorId: string | null): Promise<number> {
  const donors = await prisma.donor.findMany({
    where: { cnicHash: { in: citizens.map((citizen) => cnicFingerprint(citizen.cnic)) } },
    select: { id: true, cnicHash: true },
  });
  const idOf = new Map(donors.map((donor) => [donor.cnicHash, donor.id]));
  const rows: { donorId: string; regularDonor: boolean; emergencyAlerts: boolean }[] = [];
  citizens.forEach((citizen, index) => {
    const donorId = idOf.get(cnicFingerprint(citizen.cnic));
    const regularDonor = index % 9 < 4;
    const emergencyAlerts = index % 17 !== 5;
    // No row means the defaults (alerts on, programme off), so only the others need one.
    if (donorId && donorId !== demoDonorId && (regularDonor || !emergencyAlerts)) rows.push({ donorId, regularDonor, emergencyAlerts });
  });
  if (demoDonorId) rows.push({ donorId: demoDonorId, regularDonor: true, emergencyAlerts: true });
  await prisma.donorPreference.createMany({ data: rows, skipDuplicates: true });
  return rows.filter((row) => row.regularDonor).length;
}

/** The care plans, each with as much of its panel as the regular donors nearby can fill. */
async function demoPlans(prisma: PrismaClient, bankId: string, demoDonorId: string | null): Promise<number> {
  const today = bankToday();
  // A donor is promised to one patient at a time. The demo donor is kept
  // free, so that an invitation can be waiting for them.
  const taken: string[] = demoDonorId ? [demoDonorId] : [];
  let made = 0;

  for (const demo of DEMO_PLANS) {
    const hospital = await prisma.hospital.findUnique({ where: { name: demo.hospital } });
    const staff = hospital ? await prisma.user.findFirst({ where: { hospitalId: hospital.id, role: 'HOSPITAL_STAFF' }, orderBy: { createdAt: 'asc' } }) : null;
    if (!hospital || !staff) continue;

    const nextVisitOn = addDays(today, demo.nextInDays);
    const started = addDays(nextVisitOn, -demo.intervalDays * (demo.visitsDone + 1));
    const plan = await prisma.carePlan.create({
      data: {
        hospitalId: hospital.id, createdById: staff.id, patientRef: demo.patientRef, bloodGroup: demo.bloodGroup,
        unitsPerVisit: demo.units, intervalDays: demo.intervalDays, nextVisitOn, lastVisitOn: addDays(nextVisitOn, -demo.intervalDays),
        visitsDone: demo.visitsDone, status: demo.paused ? 'PAUSED' : 'ACTIVE', notes: demo.notes ?? null, createdAt: started,
      },
    });
    made++;

    const wanted = demo.active + (demo.invited ?? 0) + (demo.declined ?? 0);
    if (wanted === 0) continue;
    const candidates = await findDonors(prisma, { patientGroup: demo.bloodGroup, city: hospital.city, consent: 'REGULAR', excludeDonorIds: taken });
    const panel = candidates.slice(0, wanted).map((donor, index) => {
      const status = index < demo.active ? ('ACTIVE' as const) : index < demo.active + (demo.invited ?? 0) ? ('INVITED' as const) : ('DECLINED' as const);
      // Long-standing members were asked when the plan began. An open invitation is two days old.
      const askedAt = status === 'INVITED' ? addDays(new Date(), -2) : addDays(started, 2 + index);
      return {
        planId: plan.id, donorId: donor.id, status, invitedById: bankId, createdAt: askedAt,
        respondedAt: status === 'INVITED' ? null : addDays(askedAt, 1),
        // Donors without an account answered by phone.
        byStaff: status !== 'INVITED' && !donor.hasAccount,
      };
    });
    await prisma.carePlanDonor.createMany({ data: panel });
    taken.push(...panel.filter((member) => member.status !== 'DECLINED').map((member) => member.donorId));
  }

  // One invitation waits for the demo donor: to the first running plan near
  // them that their blood is safe for and that still lacks donors.
  if (demoDonorId) {
    const plans = await prisma.carePlan.findMany({ where: { status: 'ACTIVE' }, include: { hospital: { select: { city: true } } }, orderBy: { serial: 'asc' } });
    for (const plan of plans) {
      const fits = (await findDonors(prisma, { patientGroup: plan.bloodGroup as BloodGroup, city: plan.hospital.city, consent: 'REGULAR' })).some((donor) => donor.id === demoDonorId);
      if (!fits) continue;
      await prisma.carePlanDonor.create({ data: { planId: plan.id, donorId: demoDonorId, invitedById: bankId, createdAt: new Date(Date.now() - 20 * HOUR_MS) } });
      break;
    }
  }
  return made;
}

/** Marks a few answers on an alert, as if those donors had been reached. */
async function demoAnswers(prisma: PrismaClient, alertId: string, sentAt: Date, keepOpenFor: string | null): Promise<void> {
  const deliveries = await prisma.alertDelivery.findMany({
    where: { alertId, ...(keepOpenFor ? { donorId: { not: keepOpenFor } } : {}) },
    include: { donor: { select: { userId: true } } },
    orderBy: { id: 'asc' },
  });
  const answers = ['COMING', 'COMING', 'DECLINED', 'COMING', 'DECLINED'] as const;
  // About a third answer, never more than the list above.
  const howMany = Math.min(answers.length, Math.ceil(deliveries.length / 3));
  for (let index = 0; index < howMany; index++) {
    const delivery = deliveries[index]!;
    await prisma.alertDelivery.update({
      where: { id: delivery.id },
      data: {
        response: answers[index]!,
        respondedAt: new Date(sentAt.getTime() + (4 + index * 3) * MINUTE_MS),
        byStaff: delivery.donor.userId === null,
        seenAt: delivery.donor.userId === null ? null : new Date(sentAt.getTime() + 2 * MINUTE_MS),
      },
    });
  }
}

/** The rows of an alert are made "now". This moves them back to when the demo says the alert was sent. */
async function backdate(prisma: PrismaClient, alertId: string, sentAt: Date): Promise<void> {
  await prisma.donorAlert.update({ where: { id: alertId }, data: { createdAt: sentAt } });
  await prisma.alertDelivery.updateMany({ where: { alertId }, data: { createdAt: sentAt } });
}

/** Alerts at every stage: one that finished, one sent by the system, one sent by staff. */
async function demoAlerts(prisma: PrismaClient, bankId: string, demoDonor: { id: string; bloodGroup: string | null; city: string } | null): Promise<number> {
  const today = bankToday();
  let made = 0;

  // 1. Finished: donors were asked for an urgent request that has since been delivered.
  const delivered = await prisma.bloodRequest.findFirst({
    where: { status: 'DELIVERED', urgency: 'URGENT' },
    include: { hospital: { select: { name: true, city: true } } },
    orderBy: { createdAt: 'desc' },
  });
  const earlierNeed = delivered ? needOfRequest(delivered) : null;
  if (delivered && earlierNeed) {
    const sentAt = new Date(delivered.createdAt.getTime() + 20 * MINUTE_MS);
    const earlier = await prisma.$transaction((tx) => sendAlert(tx, { ...earlierNeed, requestId: delivered.id, createdById: bankId }, sentAt));
    if (earlier) {
      await backdate(prisma, earlier.id, sentAt);
      await demoAnswers(prisma, earlier.id, sentAt, null);
      made++;
    }
  }

  // 2. Asking now, sent by the system: an emergency that the shelf cannot cover.
  const emergencies = await prisma.bloodRequest.findMany({
    where: { status: 'PENDING', urgency: 'EMERGENCY', alerts: { none: {} } },
    include: { hospital: { select: { name: true, city: true } } },
  });
  for (const request of emergencies) {
    const onShelf = await prisma.bloodUnit.count({ where: { ...usable(today), bloodGroup: request.bloodGroup } });
    const need = needOfRequest(request);
    if (!need || onShelf >= request.unitsRequested) continue;
    const sentAt = new Date(Math.max(request.createdAt.getTime(), Date.now() - 15 * MINUTE_MS));
    const alert = await prisma.$transaction((tx) => sendAlert(tx, { ...need, requestId: request.id }, sentAt));
    if (!alert) continue;
    await backdate(prisma, alert.id, sentAt);
    await demoAnswers(prisma, alert.id, sentAt, demoDonor?.id ?? null);
    made++;
  }

  // 3. Asking now, sent by staff, and addressed to the demo donor among
  //    others, so that signing in as the demo donor shows an alert to answer.
  if (demoDonor?.bloodGroup) {
    const alreadyAsked = await prisma.alertDelivery.count({ where: { donorId: demoDonor.id, alert: { status: 'OPEN', expiresAt: { gt: new Date() } } } });
    if (alreadyAsked === 0) {
      const cities = citiesNear(demoDonor.city).map((entry) => entry.city);
      const hospital =
        (await prisma.hospital.findFirst({ where: { city: demoDonor.city } })) ?? (await prisma.hospital.findFirst({ where: { city: { in: cities } } }));
      const sentAt = new Date(Date.now() - 40 * MINUTE_MS);
      const alert = await prisma.$transaction((tx) =>
        sendAlert(
          tx,
          {
            bloodGroup: demoDonor.bloodGroup as BloodGroup,
            city: hospital?.city ?? demoDonor.city,
            place: hospital?.name ?? 'PCBB Central Blood Bank',
            urgency: 'URGENT',
            unitsNeeded: 2,
            createdById: bankId,
          },
          sentAt,
        ),
      );
      if (alert) {
        await backdate(prisma, alert.id, sentAt);
        await demoAnswers(prisma, alert.id, sentAt, demoDonor.id);
        made++;
      }
    }
  }
  return made;
}

async function demoFamily(prisma: PrismaClient, owner: { id: string }, donor: { bloodGroup: string | null; city: string }): Promise<number> {
  await prisma.familyMember.createMany({
    data: DEMO_FAMILY.map((person, index) => ({
      ownerId: owner.id,
      nameEnc: encrypt(person.name, 'family.name'),
      relation: person.relation,
      bloodGroup: person.sameAsDonor ? donor.bloodGroup : person.bloodGroup,
      city: donor.city,
      createdAt: new Date(Date.now() - (30 - index) * 24 * HOUR_MS),
    })),
  });
  return DEMO_FAMILY.length;
}

/**
 * Adds the demo data for alerts, the family circle and care plans.
 * `citizens` are the people the seed registered as donors, in the same order.
 */
export async function seedMatching(prisma: PrismaClient, citizens: Citizen[]) {
  // Added once. Any row in these tables means this database already has the
  // demo data, or is in real use: leave it alone.
  const alreadyThere =
    (await prisma.donorPreference.count()) + (await prisma.donorAlert.count()) + (await prisma.carePlan.count()) + (await prisma.familyMember.count()) > 0;
  if (alreadyThere) return { regularDonors: 0, plans: 0, alerts: 0, family: 0 };

  const bank = await prisma.user.findUniqueOrThrow({ where: { email: 'bank@pcbb.test' } });
  const demoUser = await prisma.user.findUnique({ where: { email: 'donor@pcbb.test' }, include: { donor: true } });
  const demoDonor = demoUser?.donor ?? null;

  const regularDonors = await demoPreferences(prisma, citizens, demoDonor?.id ?? null);
  const plans = await demoPlans(prisma, bank.id, demoDonor?.id ?? null);
  const alerts = await demoAlerts(prisma, bank.id, demoDonor);
  const family = demoUser && demoDonor ? await demoFamily(prisma, demoUser, demoDonor) : 0;
  return { regularDonors, plans, alerts, family };
}
