// Emergency alerts to donors.
//
//   The blood bank   previews who would be reached, sends an alert, watches
//                    the answers come in, types in an answer taken by phone,
//                    and closes the alert.
//   A donor          sees the alerts sent to them, answers "I can come" or
//                    "not this time", and can switch alerts off.
//   A hospital       sees, on its own request, how many donors were asked
//                    and how many are coming. Never who.
//
// An alert tells donors a blood group, a place and how urgent it is. It
// never carries anything about the patient.
import { Router, type Request } from 'express';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import {
  alertCounts, alertInclude, alertNumberOf, alertSummary, audienceFor, audienceSummary, deliveryInclude, deliveryView, endedBecause,
  needOfRequest, openAlerts, ownAlertView, sendAlert, type AlertNeed,
} from '../lib/alerts.js';
import { audit } from '../lib/audit.js';
import { openInvitations } from '../lib/carePlans.js';
import { KNOWN_CITIES } from '../lib/cities.js';
import { firstProblem, handle, limiter, Refusal } from '../lib/http.js';
import { ALERT_MAX_DONORS, ALERT_OPEN_HOURS, ALERT_QUIET_HOURS, ALERT_URGENCIES, NEARBY_KM } from '../lib/matchRules.js';
import { prisma } from '../lib/prisma.js';
import { bloodGroupField } from '../lib/validation.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const alertsRouter = Router();
alertsRouter.use(requireAuth);

const canRead = requireRole('SUPER_ADMIN', 'BANK_STAFF', 'AUDITOR');
const canSend = requireRole('SUPER_ADMIN', 'BANK_STAFF');
const donorOnly = requireRole('DONOR');
const canSeeRequests = requireRole('SUPER_ADMIN', 'BANK_STAFF', 'AUDITOR', 'HOSPITAL_STAFF');

const NOT_FOUND = 'Alert not found';
const NOT_OPEN = 'This alert is closed. It no longer takes answers';

// ============================================================ For the donor

/** The donor record of the signed-in person, or null when the account has none. */
const ownDonor = (req: Request) => prisma.donor.findUnique({ where: { userId: req.user!.id }, select: { id: true } });

// The alerts sent to me: the ones still asking first, then the latest that ended.
alertsRouter.get('/mine', donorOnly, handle(async (req, res) => {
  const donor = await ownDonor(req);
  if (!donor) {
    res.json({ hasDonorRecord: false, emergencyAlerts: false, open: [], past: [] });
    return;
  }
  const now = new Date();
  const include = { alert: { include: { request: { select: { status: true } } } }, donor: { select: { lastDonationAt: true } } } as const;
  const [preference, open, past] = await Promise.all([
    prisma.donorPreference.findUnique({ where: { donorId: donor.id } }),
    prisma.alertDelivery.findMany({ where: { donorId: donor.id, alert: openAlerts(now) }, include, orderBy: { createdAt: 'desc' } }),
    prisma.alertDelivery.findMany({ where: { donorId: donor.id, alert: { NOT: openAlerts(now) } }, include, orderBy: { createdAt: 'desc' }, take: 10 }),
  ]);
  // The blood bank can tell "has not seen it" from "saw it and did not answer".
  await prisma.alertDelivery.updateMany({ where: { id: { in: open.map((row) => row.id) }, seenAt: null }, data: { seenAt: now } });
  res.json({
    hasDonorRecord: true,
    emergencyAlerts: preference?.emergencyAlerts ?? true,
    open: open.map((row) => ownAlertView(row, now)),
    past: past.map((row) => ownAlertView(row, now)),
  });
}));

// How many things are waiting for my answer, for the number next to "Alerts" in the menu.
alertsRouter.get('/mine/count', donorOnly, handle(async (req, res) => {
  const donor = await ownDonor(req);
  if (!donor) {
    res.json({ alerts: 0, invitations: 0 });
    return;
  }
  const [alerts, invitations] = await Promise.all([
    prisma.alertDelivery.count({ where: { donorId: donor.id, response: 'NONE', alert: openAlerts() } }),
    prisma.carePlanDonor.count({ where: openInvitations(donor.id) }),
  ]);
  res.json({ alerts, invitations });
}));

const answerSchema = z.object({ response: z.enum(['COMING', 'DECLINED'], { message: 'Choose whether you can come' }) });

alertsRouter.post('/mine/:alertId/respond', donorOnly, handle(async (req, res) => {
  const parsed = answerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Choose whether you can come') });
    return;
  }
  const donor = await ownDonor(req);
  // An alert that was not sent to this donor answers exactly like one that does not exist.
  const delivery = donor
    ? await prisma.alertDelivery.findUnique({ where: { alertId_donorId: { alertId: req.params.alertId!, donorId: donor.id } }, select: { id: true } })
    : null;
  if (!delivery) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  // "Only while it is still open", checked by the database in the same step as the change.
  const changed = await prisma.alertDelivery.updateMany({
    where: { id: delivery.id, alert: openAlerts() },
    data: { response: parsed.data.response, respondedAt: new Date(), byStaff: false, seenAt: new Date() },
  });
  if (changed.count !== 1) {
    res.status(409).json({ error: NOT_OPEN });
    return;
  }
  await audit(req, 'ALERT_ANSWERED', 'DonorAlert', req.params.alertId, parsed.data.response);
  const row = await prisma.alertDelivery.findUniqueOrThrow({
    where: { id: delivery.id },
    include: { alert: { include: { request: { select: { status: true } } } }, donor: { select: { lastDonationAt: true } } },
  });
  res.json(ownAlertView(row));
}));

const preferenceSchema = z.object({ emergencyAlerts: z.boolean({ message: 'Choose on or off' }) });

// The donor's own switch. Off means no alert is ever addressed to them.
alertsRouter.put('/preferences', donorOnly, handle(async (req, res) => {
  const parsed = preferenceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Choose on or off') });
    return;
  }
  const donor = await ownDonor(req);
  if (!donor) {
    res.status(404).json({ error: 'This account has no donor record' });
    return;
  }
  const { emergencyAlerts } = parsed.data;
  await prisma.donorPreference.upsert({ where: { donorId: donor.id }, update: { emergencyAlerts }, create: { donorId: donor.id, emergencyAlerts } });
  await audit(req, 'ALERT_PREFERENCE', 'Donor', donor.id, emergencyAlerts ? 'on' : 'off');
  res.json({ emergencyAlerts });
}));

// ======================================================= For the blood bank

const VIEWS = ['open', 'closed', 'all'] as const;
const listSchema = z.object({
  view: z.enum(VIEWS).default('open'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

alertsRouter.get('/', canRead, handle(async (req, res) => {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid list options' });
    return;
  }
  const { view, page, pageSize } = parsed.data;
  const now = new Date();
  const where: Prisma.DonorAlertWhereInput = view === 'open' ? openAlerts(now) : view === 'closed' ? { NOT: openAlerts(now) } : {};
  const [total, open, rows] = await Promise.all([
    prisma.donorAlert.count({ where }),
    prisma.donorAlert.count({ where: openAlerts(now) }),
    prisma.donorAlert.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize, include: alertInclude }),
  ]);
  res.json({ total, page, pageSize, view, open, items: rows.map((row) => alertSummary(row, now)) });
}));

// What the "Alert donors" form offers and the rules it explains.
alertsRouter.get('/options', canRead, handle(async (_req, res) => {
  res.json({
    cities: KNOWN_CITIES,
    urgencies: ALERT_URGENCIES,
    rules: { nearbyKm: NEARBY_KM, maxDonors: ALERT_MAX_DONORS, quietHours: ALERT_QUIET_HOURS, openHours: ALERT_OPEN_HOURS },
  });
}));

const needSchema = z.object({
  bloodGroup: bloodGroupField,
  city: z.string({ message: 'Choose the city' }).trim().min(2, 'Choose the city').max(60, 'That city name is too long'),
  place: z
    .string({ message: 'Enter where donors should come' })
    .trim()
    .min(3, 'Enter where donors should come, for example the name of the hospital')
    .max(120, 'Keep the place under 120 characters'),
  urgency: z.enum(ALERT_URGENCIES as [string, ...string[]], { message: 'Choose how urgent the need is' }),
  unitsNeeded: z.coerce
    .number({ message: 'Enter how many bags are needed' })
    .int('Enter a whole number of bags')
    .min(1, 'Enter at least 1 bag')
    .max(50, 'An alert can ask for up to 50 bags'),
});

const fromRequestSchema = z.object({ requestId: z.string().min(1).max(40) });

/**
 * What the alert would ask for. Either it is for a hospital request (then
 * every detail comes from that request, and nothing from the form), or the
 * blood bank types the need in itself, for example when a group runs low.
 */
async function needFrom(input: unknown): Promise<AlertNeed & { requestId: string | null }> {
  const forRequest = fromRequestSchema.safeParse(input);
  if (forRequest.success) {
    const request = await prisma.bloodRequest.findUnique({
      where: { id: forRequest.data.requestId },
      include: { hospital: { select: { name: true, city: true } } },
    });
    if (!request) throw new Refusal(404, 'Request not found');
    if (request.status !== 'PENDING') throw new Refusal(409, 'This request is no longer waiting for blood, so there is nothing to alert donors about');
    const need = needOfRequest(request);
    if (!need) throw new Refusal(422, 'Alerts are for urgent and emergency requests. A routine request is met from stock');
    return { ...need, requestId: request.id };
  }
  const typed = needSchema.safeParse(input);
  if (!typed.success) throw new Refusal(400, firstProblem(typed.error, 'Invalid alert details'));
  return { ...(typed.data as AlertNeed), requestId: null };
}

/** An alert that is still asking donors for the same request, if there is one. */
const openAlertFor = (db: Prisma.TransactionClient, requestId: string) =>
  db.donorAlert.findFirst({ where: { requestId, ...openAlerts() }, select: { id: true, serial: true, createdAt: true } });

// "Who would this reach?" Sends nothing. Names no donor: numbers only.
alertsRouter.post('/preview', canSend, handle(async (req, res) => {
  const need = await needFrom(req.body);
  const audience = await audienceFor(prisma, need);
  const existing = need.requestId ? await openAlertFor(prisma, need.requestId) : null;
  res.json({
    need,
    ...audienceSummary(need, audience),
    rules: { nearbyKm: NEARBY_KM, maxDonors: ALERT_MAX_DONORS, quietHours: ALERT_QUIET_HOURS },
    existingAlert: existing ? { id: existing.id, number: alertNumberOf(existing) } : null,
  });
}));

// A signed-in member of staff is needed, so this is not open to the
// internet. The limit is for a stolen or misused staff account.
const sendLimiter = limiter(20, 15, 'Too many alerts in a short time. Try again in a few minutes');

alertsRouter.post('/', canSend, sendLimiter, handle(async (req, res) => {
  const need = await needFrom(req.body);
  const sent = await prisma.$transaction(async (tx) => {
    if (need.requestId) {
      const existing = await openAlertFor(tx, need.requestId);
      if (existing) throw new Refusal(409, `Donors were already alerted for this request (${alertNumberOf(existing)}). Close that alert before sending another`);
    }
    return sendAlert(tx, { ...need, createdById: req.user!.id });
  });
  if (!sent) {
    res.status(409).json({
      error: `No donor can be alerted right now. Either nobody nearby has a safe blood group and is free to donate, or they were all alerted in the last ${ALERT_QUIET_HOURS} hours`,
    });
    return;
  }
  await audit(req, 'ALERT_SENT', 'DonorAlert', sent.id, `${sent.donors} donors, ${need.bloodGroup}, ${need.city}`);
  res.status(201).json(await detail(sent.id));
}));

// What a request's page shows about its alerts: numbers only. A hospital
// reaches this for its own requests and no others.
alertsRouter.get('/request/:requestId', canSeeRequests, handle(async (req, res) => {
  const request = await prisma.bloodRequest.findFirst({
    where: { id: req.params.requestId, ...(req.user!.role === 'HOSPITAL_STAFF' ? { hospitalId: req.user!.hospitalId ?? 'none' } : {}) },
    select: { id: true },
  });
  if (!request) {
    res.status(404).json({ error: 'Request not found' });
    return;
  }
  const now = new Date();
  const rows = await prisma.donorAlert.findMany({ where: { requestId: request.id }, orderBy: { createdAt: 'desc' }, include: alertInclude });
  const linked = req.user!.role !== 'HOSPITAL_STAFF';
  res.json({
    alerts: rows.map((row) => ({
      // Hospitals get no way into the alert's own page, where the donors are listed.
      id: linked ? row.id : null,
      number: alertNumberOf(row),
      sentAt: row.createdAt,
      automatic: row.createdById === null,
      open: endedBecause(row, now) === null,
      endedBecause: endedBecause(row, now),
      counts: alertCounts(row, row.deliveries),
    })),
  });
}));

/** One alert with the donors it went to, as the blood bank sees it. */
async function detail(id: string) {
  const row = await prisma.donorAlert.findUnique({ where: { id }, include: alertInclude });
  if (!row) throw new Refusal(404, NOT_FOUND);
  const deliveries = await prisma.alertDelivery.findMany({ where: { alertId: id }, include: deliveryInclude });
  // Whoever is coming first, then those not heard from, then those who cannot.
  const order = { COMING: 0, NONE: 1, DECLINED: 2 };
  deliveries.sort((x, y) => order[x.response] - order[y.response] || x.donor.fullName.localeCompare(y.donor.fullName));
  return { ...alertSummary(row), message: row.message, deliveries: deliveries.map((delivery) => deliveryView(row, delivery)) };
}

alertsRouter.get('/:id', canRead, handle(async (req, res) => {
  const answer = await detail(req.params.id!);
  await audit(req, 'VIEW', 'DonorAlert', answer.id, `${answer.deliveries.length} donors listed`);
  res.json(answer);
}));

const closeSchema = z.object({ reason: z.string().trim().max(200, 'Keep the reason under 200 characters').nullish() });

alertsRouter.post('/:id/close', canSend, handle(async (req, res) => {
  const parsed = closeSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Invalid reason') });
    return;
  }
  const changed = await prisma.donorAlert.updateMany({
    where: { id: req.params.id, ...openAlerts() },
    data: { status: 'CLOSED', closedAt: new Date(), closeReason: parsed.data.reason || 'Closed by the blood bank' },
  });
  if (changed.count !== 1) {
    // Either there is no such alert, or it has already stopped.
    const exists = await prisma.donorAlert.findUnique({ where: { id: req.params.id }, select: { id: true } });
    res.status(exists ? 409 : 404).json({ error: exists ? 'This alert is already closed' : NOT_FOUND });
    return;
  }
  await audit(req, 'ALERT_CLOSED', 'DonorAlert', req.params.id);
  res.json(await detail(req.params.id!));
}));

const recordSchema = z.object({ response: z.enum(['COMING', 'DECLINED', 'NONE'], { message: 'Choose the answer the donor gave' }) });

// Staff phoned the donor and type in what they said. NONE takes a wrong entry back.
alertsRouter.post('/:id/deliveries/:deliveryId', canSend, handle(async (req, res) => {
  const parsed = recordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Choose the answer the donor gave') });
    return;
  }
  const { response } = parsed.data;
  const changed = await prisma.alertDelivery.updateMany({
    where: { id: req.params.deliveryId, alertId: req.params.id, alert: openAlerts() },
    data: response === 'NONE' ? { response, respondedAt: null, byStaff: false } : { response, respondedAt: new Date(), byStaff: true },
  });
  if (changed.count !== 1) {
    const exists = await prisma.alertDelivery.findFirst({ where: { id: req.params.deliveryId, alertId: req.params.id }, select: { id: true } });
    res.status(exists ? 409 : 404).json({ error: exists ? NOT_OPEN : NOT_FOUND });
    return;
  }
  await audit(req, 'ALERT_ANSWER_RECORDED', 'AlertDelivery', req.params.deliveryId, response);
  res.json(await detail(req.params.id!));
}));
