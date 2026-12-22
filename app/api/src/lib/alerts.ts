// Emergency alerts: a call to the donors who can help with an urgent need
// for blood. This file decides who is asked, what they are told, and how an
// alert is described to the blood bank, to a hospital and to a donor.
//
// PCBB has no text message or email service yet. An alert is therefore
// delivered inside the app (the donor sees it when they sign in), and the
// words that a text message would carry are kept with it. Staff can also
// phone a donor and type the answer in for them.
import type { AlertDelivery, AlertResponse, DonorAlert, Prisma, RequestStatus } from '@prisma/client';
import type { BloodGroup } from './compatibility.js';
import { bankToday } from './dates.js';
import { citiesNear, countByGroup, findDonors, type MatchedDonor } from './donorMatch.js';
import { ALERT_MAX_DONORS, ALERT_OPEN_HOURS, ALERT_QUIET_HOURS, type AlertUrgency } from './matchRules.js';
import { prisma } from './prisma.js';
import { stockFor } from './requests.js';
import { requestNumberOf } from './stock.js';

type Db = Prisma.TransactionClient;
const HOUR_MS = 3600 * 1000;

export const alertNumberOf = (alert: { serial: number; createdAt: Date }): string =>
  `ALT-${alert.createdAt.getUTCFullYear()}-${String(alert.serial).padStart(6, '0')}`;

export interface AlertNeed {
  bloodGroup: BloodGroup;
  city: string;
  /** Where donors are asked to come, for example the hospital's name. */
  place: string;
  urgency: AlertUrgency;
  unitsNeeded: number;
}

/**
 * The words every donor on the list gets. They name the blood group, the
 * place and the urgency. They say nothing about the patient: the person
 * reading may be a neighbour.
 */
export function alertMessage(need: Pick<AlertNeed, 'bloodGroup' | 'place' | 'city' | 'urgency'>): string {
  const when = need.urgency === 'EMERGENCY' ? 'is needed now for an emergency' : 'is needed urgently';
  return (
    `PCBB: ${need.bloodGroup} blood ${when} at ${need.place}, ${need.city}. Your blood group can help. ` +
    'If you are well and can give blood today, please answer in your PCBB account or come to the blood bank. Thank you.'
  );
}

// ---------------------------------------------------------------- Who is asked

export interface AlertAudience {
  /** The donors the alert would go to, best match first. */
  chosen: MatchedDonor[];
  /** Matching donors left out because they were alerted within the quiet hours. */
  resting: number;
  /** Matching donors left out because the alert is full. */
  overLimit: number;
}

/** Works out who an alert for this need would reach right now. */
export async function audienceFor(db: Db, need: Pick<AlertNeed, 'bloodGroup' | 'city'>, now: Date = new Date()): Promise<AlertAudience> {
  const matching = await findDonors(db, { patientGroup: need.bloodGroup, city: need.city, consent: 'ALERTS', ableToGiveOn: bankToday(now) });
  const recent = await db.alertDelivery.findMany({
    where: { donorId: { in: matching.map((donor) => donor.id) }, createdAt: { gt: new Date(now.getTime() - ALERT_QUIET_HOURS * HOUR_MS) } },
    select: { donorId: true },
  });
  const alertedLately = new Set(recent.map((row) => row.donorId));
  const free = matching.filter((donor) => !alertedLately.has(donor.id));
  return { chosen: free.slice(0, ALERT_MAX_DONORS), resting: matching.length - free.length, overLimit: Math.max(0, free.length - ALERT_MAX_DONORS) };
}

/** What staff are shown before they press "Send": how many donors, of which groups, from where. */
export function audienceSummary(need: AlertNeed, audience: AlertAudience) {
  const cities = citiesNear(need.city).map((entry) => ({
    ...entry,
    donors: audience.chosen.filter((donor) => donor.city === entry.city).length,
  }));
  return {
    donors: audience.chosen.length,
    withAccount: audience.chosen.filter((donor) => donor.hasAccount).length,
    byGroup: countByGroup(audience.chosen, need.bloodGroup),
    cities,
    resting: audience.resting,
    overLimit: audience.overLimit,
    message: alertMessage(need),
    openHours: ALERT_OPEN_HOURS[need.urgency],
  };
}

// ------------------------------------------------------------------ Sending

/**
 * Creates the alert and one delivery per donor. Returns null, and creates
 * nothing, when no donor matches: an alert that reaches nobody would only
 * make the screen claim that help is on its way.
 */
export async function sendAlert(
  db: Db,
  need: AlertNeed & { requestId?: string | null; createdById?: string | null },
  now: Date = new Date(),
): Promise<{ id: string; donors: number } | null> {
  const { chosen } = await audienceFor(db, need, now);
  if (chosen.length === 0) return null;
  const alert = await db.donorAlert.create({
    data: {
      requestId: need.requestId ?? null,
      bloodGroup: need.bloodGroup,
      unitsNeeded: need.unitsNeeded,
      urgency: need.urgency,
      city: need.city,
      place: need.place,
      message: alertMessage(need),
      expiresAt: new Date(now.getTime() + ALERT_OPEN_HOURS[need.urgency] * HOUR_MS),
      createdById: need.createdById ?? null,
      deliveries: { create: chosen.map((donor) => ({ donorId: donor.id })) },
    },
    select: { id: true },
  });
  return { id: alert.id, donors: chosen.length };
}

/** The need behind a hospital request, as an alert would state it. */
export function needOfRequest(request: { bloodGroup: string; unitsRequested: number; urgency: string; hospital: { name: string; city: string } }): AlertNeed | null {
  if (request.urgency !== 'EMERGENCY' && request.urgency !== 'URGENT') return null;
  return {
    bloodGroup: request.bloodGroup as BloodGroup,
    city: request.hospital.city,
    place: request.hospital.name,
    urgency: request.urgency,
    unitsNeeded: request.unitsRequested,
  };
}

/**
 * Called when a hospital files a request. If it is an emergency and the
 * shelf cannot cover it with the patient's own blood group, matching donors
 * nearby are alerted at once, without waiting for someone at the blood bank
 * to look at a screen.
 *
 * Only emergencies do this. For an urgent request the blood bank decides
 * (see the "Alert donors" button), so a single hospital account cannot make
 * donors' phones ring all day.
 *
 * A failure here must never stop the request itself, so it is caught.
 */
export async function alertForEmergency(request: {
  id: string;
  bloodGroup: string;
  unitsRequested: number;
  urgency: string;
  neededBy: Date;
  hospital: { name: string; city: string };
}): Promise<{ id: string; donors: number } | null> {
  if (request.urgency !== 'EMERGENCY') return null;
  try {
    const stock = await stockFor(prisma, request);
    if (stock.sameGroup >= request.unitsRequested) return null;
    const need = needOfRequest(request);
    return need ? await prisma.$transaction((tx) => sendAlert(tx, { ...need, requestId: request.id })) : null;
  } catch (error) {
    console.error('Could not send the automatic donor alert', error);
    return null;
  }
}

// ------------------------------------------------------ Open, closed and why

/**
 * An alert stops asking when someone closes it, when its time runs out, or
 * when the request behind it is no longer waiting (the blood was found, or
 * the request was withdrawn). The last two need no nightly job: the time
 * and the request are part of the question.
 */
export const openAlerts = (now: Date = new Date()): Prisma.DonorAlertWhereInput => ({
  status: 'OPEN',
  expiresAt: { gt: now },
  OR: [{ requestId: null }, { request: { status: 'PENDING' } }],
});

type AlertRow = DonorAlert & { request?: { status: RequestStatus } | null };

/** Null while the alert is open. Otherwise, in a few words, why it stopped. */
export function endedBecause(alert: AlertRow, now: Date = new Date()): string | null {
  if (alert.status === 'CLOSED') return alert.closeReason ?? 'Closed by the blood bank';
  if (alert.request && alert.request.status !== 'PENDING') {
    return alert.request.status === 'CANCELLED' || alert.request.status === 'REJECTED' ? 'The request was withdrawn' : 'The blood was found';
  }
  if (alert.expiresAt <= now) return 'Its time ran out';
  return null;
}

// ------------------------------------------------------------ What goes out

type DeliveryForCount = Pick<AlertDelivery, 'response'> & { donor: { lastDonationAt: Date | null } };

/** True when the donor has given blood since the alert went out. */
const gaveSince = (alert: { createdAt: Date }, donor: { lastDonationAt: Date | null }): boolean =>
  donor.lastDonationAt !== null && donor.lastDonationAt >= bankToday(alert.createdAt);

export function alertCounts(alert: { createdAt: Date }, deliveries: DeliveryForCount[]) {
  const count = (response: AlertResponse) => deliveries.filter((delivery) => delivery.response === response).length;
  return {
    alerted: deliveries.length,
    coming: count('COMING'),
    declined: count('DECLINED'),
    waiting: count('NONE'),
    donated: deliveries.filter((delivery) => gaveSince(alert, delivery.donor)).length,
  };
}

export const alertInclude = {
  request: { select: { id: true, serial: true, createdAt: true, status: true, hospital: { select: { name: true } } } },
  createdBy: { select: { fullName: true } },
  deliveries: { select: { response: true, donor: { select: { lastDonationAt: true } } } },
} satisfies Prisma.DonorAlertInclude;

type AlertWithCounts = Prisma.DonorAlertGetPayload<{ include: typeof alertInclude }>;

/** One line of the blood bank's list of alerts. */
export function alertSummary(row: AlertWithCounts, now: Date = new Date()) {
  const ended = endedBecause(row, now);
  return {
    id: row.id,
    number: alertNumberOf(row),
    bloodGroup: row.bloodGroup,
    unitsNeeded: row.unitsNeeded,
    urgency: row.urgency,
    city: row.city,
    place: row.place,
    sentAt: row.createdAt,
    expiresAt: row.expiresAt,
    open: ended === null,
    endedBecause: ended,
    // Sent by the system itself, for an emergency the shelf could not cover.
    automatic: row.createdById === null,
    sentBy: row.createdBy?.fullName ?? null,
    request: row.request ? { id: row.request.id, number: requestNumberOf(row.request), hospital: row.request.hospital.name } : null,
    counts: alertCounts(row, row.deliveries),
  };
}

export const deliveryInclude = {
  donor: { select: { id: true, fullName: true, bloodGroup: true, city: true, lastDonationAt: true, userId: true } },
} satisfies Prisma.AlertDeliveryInclude;

type DeliveryRow = Prisma.AlertDeliveryGetPayload<{ include: typeof deliveryInclude }>;

/**
 * One donor on an alert, for the blood bank. Name, group and city are what
 * a donor list shows anyway. There is no phone number here: to call a
 * donor, staff open that donor's record, and that view is written to the
 * audit log like any other.
 */
export function deliveryView(alert: { createdAt: Date }, row: DeliveryRow) {
  return {
    id: row.id,
    donorId: row.donor.id,
    fullName: row.donor.fullName,
    bloodGroup: row.donor.bloodGroup,
    city: row.donor.city,
    hasAccount: row.donor.userId !== null,
    seen: row.seenAt !== null,
    response: row.response,
    respondedAt: row.respondedAt,
    byStaff: row.byStaff,
    donated: gaveSince(alert, row.donor),
  };
}

type OwnDelivery = AlertDelivery & { alert: AlertRow; donor: { lastDonationAt: Date | null } };

/** An alert as the donor who received it sees it: the need, and their own answer. Nothing about anyone else. */
export function ownAlertView(row: OwnDelivery, now: Date = new Date()) {
  const ended = endedBecause(row.alert, now);
  return {
    id: row.alert.id,
    bloodGroup: row.alert.bloodGroup,
    urgency: row.alert.urgency,
    place: row.alert.place,
    city: row.alert.city,
    message: row.alert.message,
    sentAt: row.alert.createdAt,
    expiresAt: row.alert.expiresAt,
    open: ended === null,
    endedBecause: ended,
    response: row.response,
    respondedAt: row.respondedAt,
    byStaff: row.byStaff,
    donated: gaveSince(row.alert, row.donor),
  };
}
