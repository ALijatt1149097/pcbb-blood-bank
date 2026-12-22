// Public appeals for blood donors.
//
// A hospital's request to the blood bank is filled from the fridge. When the
// fridge cannot help (a rare group, a shortage, a hospital PCBB does not
// supply), people turn to the public: "B negative needed at City General by
// Friday". This file is that public board.
//
//   Anyone            reads the open appeals. No account, no personal details.
//   A verified person posts an appeal for a patient (identity checked by the
//                     ID service when the account was made).
//   Hospital staff    post appeals for their own hospital.
//   A donor           presses "I can donate". Only then do the donor and the
//                     person who posted the appeal see each other's phone
//                     number, and only while the appeal is open.
//   Direct requests   the person who posted an appeal can also ask a matching
//                     donor directly. Only donors who switched that on are
//                     shown, by blood group and city, without a name. The
//                     donor gets the request in their account and says yes
//                     or no. Numbers are shared on a yes, never before.
//   The blood bank    sees every appeal and the reports about it, and can
//                     take one down.
//
// What a stranger may read is decided in one place: publicAppeal() in
// lib/appeals.ts.
import { config } from '../config.js';
import { Router, type Request } from 'express';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import {
  appealInclude, appealNumberOf, donorHandle, experienceOf, liveAppeals, offerProblem, openContact, progressOf, publicAppeal, sealContact, stateOf,
} from '../lib/appeals.js';
import { awaitingDonor, awaitingOwner, gaveDayProblem, gaveForDonor, gaveStateOf, recordIfAgreed, recordProblem } from '../lib/appealDonations.js';
import { audit } from '../lib/audit.js';
import { BLOOD_GROUPS } from '../lib/bloodGroups.js';
import { CITIES } from '../lib/appealCities.js';
import { canGiveTo, isBloodGroup, recipientsOf } from '../lib/compatibility.js';
import { addDays, bankToday, dayString, parseDay } from '../lib/dates.js';
import { dateOfBirthOf } from '../lib/donorRecord.js';
import { giftNumberOf } from '../lib/gifts.js';
import { firstProblem, handle, limiter, Refusal } from '../lib/http.js';
import { decrypt, maskPhone } from '../lib/pii.js';
import {
  APPEAL_DAYS_SHOWN_AFTER, APPEAL_MAX_DAYS_AHEAD, DIRECT_REQUESTS_PER_BAG, eligibility, MAX_OPEN_APPEALS_PER_HOSPITAL, MAX_OPEN_APPEALS_PER_PERSON,
  MAX_OPEN_OFFERS_PER_DONOR, MAX_UNITS_PER_APPEAL, MAX_WAITING_REQUESTS_PER_DONOR, MIN_DAYS_BETWEEN_DONATIONS, REPORT_REASONS, REQUEST_REASONS,
} from '../lib/rules.js';
import { requestNumberOf } from '../lib/stock.js';
import { bloodGroupField, phoneField } from '../lib/validation.js';
import { optionalAuth, requireAuth, requireRole, type SessionUser } from '../middleware/auth.js';

export const appealsRouter = Router();

const NOT_FOUND = 'Appeal not found';

/** A box that must be ticked. */
const ticked = (message: string) => z.any().refine((value) => value === true, message);
const MOVED_ON = 'This appeal has changed since you opened it. Reload the page';

// Anyone on the internet can read the board, so one address gets a fair
// share and no more. Writing is limited much harder.
const boardLimiter = limiter(120, 1, 'Too many requests. Try again in a minute');
const postLimiter = limiter(10, 60, 'Too many appeals in a short time. Try again in an hour');
const offerLimiter = limiter(20, 60, 'Too many offers in a short time. Try again in an hour');
const reportLimiter = limiter(10, 60, 'Too many reports in a short time. Try again in an hour');

const isBank = (user: SessionUser): boolean => user.role === 'SUPER_ADMIN' || user.role === 'BANK_STAFF';
const bankOnly = requireRole('SUPER_ADMIN', 'BANK_STAFF');
const overseers = requireRole('SUPER_ADMIN', 'BANK_STAFF', 'AUDITOR');

/** The person who posted it, or any member of staff of the hospital it was posted for. */
const ownedBy = (appeal: { postedById: string; hospitalId: string | null }, user: SessionUser): boolean =>
  appeal.postedById === user.id || (user.role === 'HOSPITAL_STAFF' && appeal.hospitalId !== null && appeal.hospitalId === user.hospitalId);

// ------------------------------------------------------ The public board

const listSchema = z.object({
  // The patient's group ...
  bloodGroup: bloodGroupField.optional(),
  // ... or the donor's: "I am O positive, whom can I help?"
  donorGroup: bloodGroupField.optional(),
  city: z.string().trim().min(1).max(60).optional(),
  urgency: z.enum(['ROUTINE', 'URGENT', 'EMERGENCY']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(12),
});

appealsRouter.get('/', boardLimiter, handle(async (req, res) => {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid list options' });
    return;
  }
  const { bloodGroup, donorGroup, city, urgency, page, pageSize } = parsed.data;
  const live = liveAppeals();
  const where: Prisma.AppealWhereInput = {
    ...live,
    ...(bloodGroup ? { bloodGroup } : donorGroup ? { bloodGroup: { in: recipientsOf(donorGroup) } } : {}),
    ...(city ? { city } : {}),
    ...(urgency ? { urgency } : {}),
  };
  const [total, rows, open, cities] = await Promise.all([
    prisma.appeal.count({ where }),
    prisma.appeal.findMany({
      where,
      // The most urgent first, then the one whose date is closest.
      orderBy: [{ urgency: 'desc' }, { neededBy: 'asc' }, { createdAt: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: appealInclude,
    }),
    prisma.appeal.count({ where: live }),
    // The cities that have an open appeal right now, for the filter.
    prisma.appeal.groupBy({ by: ['city'], where: live, _count: { _all: true }, orderBy: { city: 'asc' } }),
  ]);
  res.json({
    total, page, pageSize, open,
    cities: cities.map((row) => ({ city: row.city, open: row._count._all })),
    items: rows.map((row) => publicAppeal(row)),
  });
}));

// A few numbers for the dashboard. A visitor gets the public total. A
// signed-in person also gets what concerns them.
appealsRouter.get('/summary', boardLimiter, optionalAuth, handle(async (req, res) => {
  const live = liveAppeals();
  const user = req.user;
  const [open, emergencies] = await Promise.all([
    prisma.appeal.count({ where: live }),
    prisma.appeal.count({ where: { ...live, urgency: 'EMERGENCY' } }),
  ]);
  const answer: Record<string, unknown> = { open, emergencies };
  if (user?.role === 'DONOR') {
    const donor = await prisma.donor.findUnique({ where: { userId: user.id }, select: { id: true, bloodGroup: true } });
    const group = BLOOD_GROUPS.find((g) => g === donor?.bloodGroup);
    answer.forYou = {
      bloodGroup: group ?? null,
      // Appeals this donor's blood could go to, not counting their own.
      canHelp: group ? await prisma.appeal.count({ where: { ...live, bloodGroup: { in: recipientsOf(group) }, postedById: { not: user.id } } }) : null,
      // Direct requests waiting for this donor's answer.
      requests: donor ? await prisma.appealOffer.count({ where: { donorId: donor.id, status: 'INVITED', appeal: live } }) : 0,
      // "This donor gave blood", said by the person who posted an appeal, waiting for the donor's own yes or no.
      toConfirm: donor ? await prisma.appealOffer.count({ where: { ...awaitingDonor, donorId: donor.id, appeal: { status: { not: 'REMOVED' } } } }) : 0,
    };
  }
  if (user && (isBank(user) || user.role === 'AUDITOR')) {
    answer.reported = await prisma.appeal.count({ where: { ...live, reports: { some: {} } } });
  }
  if (user && (user.role === 'DONOR' || user.role === 'HOSPITAL_STAFF')) {
    const mine = mineWhere(user);
    answer.mine = {
      open: await prisma.appeal.count({ where: { ...live, ...mine } }),
      // Donors who offered and are waiting for a phone call.
      offersWaiting: await prisma.appealOffer.count({ where: { status: 'OFFERED', appeal: { ...live, ...mine } } }),
      // Donors who say they gave blood and wait for this person to confirm it.
      toConfirm: await prisma.appealOffer.count({ where: { ...awaitingOwner, appeal: { ...mine, status: { not: 'REMOVED' } } } }),
    };
  }
  res.set('Cache-Control', 'no-store');
  res.json(answer);
}));

/** The appeals a person manages: their own, and for hospital staff their hospital's. */
function mineWhere(user: SessionUser): Prisma.AppealWhereInput {
  return user.role === 'HOSPITAL_STAFF' && user.hospitalId
    ? { OR: [{ postedById: user.id }, { hospitalId: user.hospitalId }] }
    : { postedById: user.id };
}

// --------------------------------------------------- Posting: who and what

type Poster =
  | { allowed: false; reason: string }
  | { allowed: true; kind: 'PERSON'; name: string }
  | { allowed: true; kind: 'HOSPITAL'; name: string; hospital: { id: string; name: string; city: string } };

/**
 * May this account post an appeal? Two kinds may: a person whose identity
 * the ID service confirmed, and hospital staff (for their own hospital).
 * That is what stands behind every appeal on the board.
 */
async function posterOf(user: SessionUser): Promise<Poster> {
  const account = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
    select: { fullName: true, nadraVerifiedAt: true, hospital: { select: { id: true, name: true, city: true } } },
  });
  if (user.role === 'HOSPITAL_STAFF') {
    return account.hospital
      ? { allowed: true, kind: 'HOSPITAL', name: account.fullName, hospital: account.hospital }
      : { allowed: false, reason: 'Your account is not linked to a hospital. Ask the administrator' };
  }
  if (user.role === 'DONOR') {
    // With open sign-up nobody is checked with the ID service, so the rule
    // would shut every new person out.
    return account.nadraVerifiedAt || config.idCheck === 'open'
      ? { allowed: true, kind: 'PERSON', name: account.fullName }
      : { allowed: false, reason: 'Only accounts whose identity was checked with the ID service can post an appeal' };
  }
  return { allowed: false, reason: 'Appeals are posted from a personal account or by hospital staff' };
}

// What the form needs before it can be filled in.
appealsRouter.get('/options', requireAuth, handle(async (req, res) => {
  const user = req.user!;
  const poster = await posterOf(user);
  const [hospitals, donor, requests] = await Promise.all([
    prisma.hospital.findMany({ select: { id: true, name: true, city: true }, orderBy: { name: 'asc' } }),
    user.role === 'DONOR' ? prisma.donor.findUnique({ where: { userId: user.id }, select: { phoneEnc: true } }) : null,
    // A hospital can post an appeal for one of its own requests that is still open.
    poster.allowed && poster.kind === 'HOSPITAL'
      ? prisma.bloodRequest.findMany({
          where: { hospitalId: poster.hospital.id, status: { in: ['PENDING', 'APPROVED'] }, appeal: null },
          orderBy: { createdAt: 'desc' },
          take: 50,
        })
      : [],
  ]);
  res.set('Cache-Control', 'no-store');
  res.json({
    canPost: poster.allowed,
    whyNot: poster.allowed ? null : poster.reason,
    kind: poster.allowed ? poster.kind : null,
    name: poster.allowed ? poster.name : null,
    ownHospital: poster.allowed && poster.kind === 'HOSPITAL' ? poster.hospital : null,
    // The person's own number, to save typing. It goes to nobody else here.
    phone: donor ? decrypt(donor.phoneEnc, 'donor.phone') : null,
    hospitals,
    cities: CITIES,
    requests: requests.map((r) => ({
      id: r.id, number: requestNumberOf(r), bloodGroup: r.bloodGroup, unitsRequested: r.unitsRequested, urgency: r.urgency,
      reason: r.reason, neededBy: dayString(r.neededBy),
    })),
    limits: {
      maxUnits: MAX_UNITS_PER_APPEAL,
      maxDaysAhead: APPEAL_MAX_DAYS_AHEAD,
      maxOpen: poster.allowed && poster.kind === 'HOSPITAL' ? MAX_OPEN_APPEALS_PER_HOSPITAL : MAX_OPEN_APPEALS_PER_PERSON,
      daysShownAfter: APPEAL_DAYS_SHOWN_AFTER,
    },
  });
}));

// The one piece of free text that reaches the public page is the name of a
// hospital. It may hold letters, digits and a little punctuation, and not
// enough digits to be a phone number or a CNIC.
const hospitalNameField = z
  .string({ message: 'Enter the name of the hospital' })
  .trim()
  .min(3, 'Enter the name of the hospital')
  .max(80, 'Keep the hospital name under 80 characters')
  .regex(/^[\p{L}\p{N} .,'&()/-]+$/u, 'Use only letters, digits and simple punctuation in the hospital name')
  .refine((value) => value.replace(/\D/g, '').length < 7, 'Do not put a phone number in the hospital name. Your number is shared only with donors who offer');

const unitsField = z.coerce
  .number({ message: 'Enter how many bags are needed' })
  .int('Enter a whole number of bags')
  .min(1, 'Ask for at least 1 bag')
  .max(MAX_UNITS_PER_APPEAL, `One appeal can ask for up to ${MAX_UNITS_PER_APPEAL} bags`);
const urgencyField = z.enum(['ROUTINE', 'URGENT', 'EMERGENCY'], { message: 'Choose how urgent it is' });
const neededByField = z
  .string({ message: 'Enter the date the blood is needed by' })
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the date as year-month-day')
  .refine((value) => dayString(parseDay(value)) === value, 'That is not a real date');

/** A needed-by date must be today or later (yesterday allowed for time zones), and not too far ahead. */
function dateProblem(day: Date): string | null {
  const today = bankToday();
  if (day < addDays(today, -1)) return 'The date the blood is needed by is in the past';
  if (day > addDays(today, APPEAL_MAX_DAYS_AHEAD)) return `An appeal can be posted up to ${APPEAL_MAX_DAYS_AHEAD} days ahead`;
  return null;
}

const createSchema = z.object({
  bloodGroup: bloodGroupField,
  unitsNeeded: unitsField,
  urgency: urgencyField,
  reason: z.enum(REQUEST_REASONS, { message: 'Choose what the blood is needed for' }),
  neededBy: neededByField,
  // A person names the hospital: one of PCBB's, or another by name and city.
  // Hospital staff do not: it is always their own.
  hospitalId: z.string().trim().max(40).nullish(),
  hospitalName: hospitalNameField.nullish(),
  city: z.enum(CITIES, { message: 'Choose the city from the list' }).nullish(),
  // The hospital request this appeal is for (hospital staff only).
  requestId: z.string().trim().max(40).nullish(),
  // Private: sent only to donors who offer.
  contactName: z.string().trim().min(3, 'Say who the donor should ask for').max(60, 'Keep the name under 60 characters').nullish(),
  contactPhone: phoneField,
  contactNote: z.string().trim().max(200, 'Keep the note under 200 characters').nullish(),
  confirm: ticked('Tick the box to confirm that the details are true and that blood is never paid for'),
});

appealsRouter.post('/', requireAuth, postLimiter, handle(async (req, res) => {
  const user = req.user!;
  const poster = await posterOf(user);
  if (!poster.allowed) {
    res.status(403).json({ error: poster.reason });
    return;
  }
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Invalid appeal details') });
    return;
  }
  const form = parsed.data;
  const day = parseDay(form.neededBy);
  const problem = dateProblem(day);
  if (problem) {
    res.status(400).json({ error: problem });
    return;
  }

  // Where the donor should go, and whose name stands behind the appeal.
  // Neither comes from the form when the account already settles it.
  let place: { hospitalId: string | null; hospitalName: string; city: string };
  let contactName: string;
  let requestId: string | null = null;
  if (poster.kind === 'HOSPITAL') {
    place = { hospitalId: poster.hospital.id, hospitalName: poster.hospital.name, city: poster.hospital.city };
    contactName = form.contactName || poster.name;
    if (form.requestId) {
      // Only a request of this same hospital, still open, without an appeal yet.
      const request = await prisma.bloodRequest.findFirst({
        where: { id: form.requestId, hospitalId: poster.hospital.id },
        select: { id: true, status: true, bloodGroup: true, appeal: { select: { id: true } } },
      });
      if (!request) throw new Refusal(404, 'Request not found');
      if (request.appeal) {
        res.status(409).json({ error: 'This request already has a public appeal', appealId: request.appeal.id });
        return;
      }
      if (request.status !== 'PENDING' && request.status !== 'APPROVED') throw new Refusal(409, 'This request is no longer waiting for blood');
      if (request.bloodGroup !== form.bloodGroup) throw new Refusal(400, `The request is for ${request.bloodGroup}. The appeal must ask for the same blood group`);
      requestId = request.id;
    }
  } else {
    // The name on the person's CNIC, as the ID service gave it. Not typed, so it cannot be made up.
    contactName = poster.name;
    if (form.hospitalId) {
      const hospital = await prisma.hospital.findUnique({ where: { id: form.hospitalId }, select: { name: true, city: true } });
      if (!hospital) throw new Refusal(400, 'Choose the hospital from the list');
      // A person's appeal is never "posted by the hospital", so no hospitalId is kept.
      place = { hospitalId: null, hospitalName: hospital.name, city: hospital.city };
    } else if (form.hospitalName && form.city) {
      place = { hospitalId: null, hospitalName: form.hospitalName, city: form.city };
    } else {
      throw new Refusal(400, form.hospitalName ? 'Choose the city from the list' : 'Enter the name of the hospital');
    }
  }

  // One account cannot fill the board.
  const mine: Prisma.AppealWhereInput = poster.kind === 'HOSPITAL' ? { hospitalId: poster.hospital.id } : { postedById: user.id };
  const max = poster.kind === 'HOSPITAL' ? MAX_OPEN_APPEALS_PER_HOSPITAL : MAX_OPEN_APPEALS_PER_PERSON;
  const open = await prisma.appeal.findMany({
    where: { ...liveAppeals(), ...mine },
    select: { id: true, bloodGroup: true, hospitalName: true, requestId: true, serial: true, createdAt: true },
  });
  // The same appeal twice is nearly always a double click.
  const twin = open.find((a) => a.bloodGroup === form.bloodGroup && a.hospitalName === place.hospitalName && a.requestId === requestId);
  if (twin && poster.kind === 'PERSON') {
    res.status(409).json({ error: `You already have an open appeal for ${form.bloodGroup} at this hospital (${appealNumberOf(twin)})`, appealId: twin.id });
    return;
  }
  if (open.length >= max) {
    res.status(409).json({
      error: poster.kind === 'HOSPITAL'
        ? `Your hospital already has ${max} open appeals. Close one that is no longer needed first`
        : `You already have ${max} open appeals. Close one that is no longer needed first`,
    });
    return;
  }

  const created = await prisma.appeal.create({
    data: {
      postedById: user.id,
      ...place,
      requestId,
      bloodGroup: form.bloodGroup,
      unitsNeeded: form.unitsNeeded,
      urgency: form.urgency,
      reason: form.reason,
      neededBy: day,
      ...sealContact({ name: contactName, phone: form.contactPhone, note: form.contactNote }),
    },
    include: detailInclude,
  });
  // The log says what was asked for and where. It does not repeat the phone number.
  await audit(req, 'CREATE', 'Appeal', created.id, `${form.unitsNeeded} x ${form.bloodGroup}, ${form.urgency}, ${place.city}`);
  res.status(201).json(await describe(created, user));
}));

// ---------------------------------------------- My appeals and my offers

appealsRouter.get('/mine', requireAuth, handle(async (req, res) => {
  const user = req.user!;
  const donor = user.role === 'DONOR' ? await prisma.donor.findUnique({ where: { userId: user.id }, select: { id: true, openToRequests: true } }) : null;
  const [posted, offers, poster] = await Promise.all([
    prisma.appeal.findMany({ where: mineWhere(user), orderBy: { createdAt: 'desc' }, take: 50, include: appealInclude }),
    donor
      ? prisma.appealOffer.findMany({
          where: { donorId: donor.id },
          orderBy: { updatedAt: 'desc' },
          take: 50,
          include: { appeal: { include: appealInclude }, donation: { select: { id: true } } },
        })
      : [],
    posterOf(user),
  ]);
  res.set('Cache-Control', 'no-store');
  res.json({
    canPost: poster.allowed,
    posted: posted.map((row) => publicAppeal(row)),
    // What the donor offered, and what they were asked directly (status INVITED until they answer).
    // `gave` says where "I gave blood" stands, so the list can show what waits for the donor.
    offers: offers.map((offer) => ({
      status: offer.status, direct: offer.direct, at: offer.createdAt, appeal: publicAppeal(offer.appeal),
      gave: offer.appeal.status === 'REMOVED' ? 'NONE' : gaveStateOf(offer),
    })),
    // Whether people who posted an appeal may ask this donor directly. Null for an account with no donor record.
    openToRequests: donor ? donor.openToRequests : null,
  });
}));

// The donor's own switch: "people who need blood may ask me directly".
const availabilitySchema = z.object({ open: z.boolean({ message: 'Say whether people may ask you directly' }) });

appealsRouter.post('/availability', requireAuth, requireRole('DONOR'), handle(async (req, res) => {
  const parsed = availabilitySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Say whether people may ask you directly') });
    return;
  }
  const changed = await prisma.donor.updateMany({ where: { userId: req.user!.id }, data: { openToRequests: parsed.data.open } });
  if (changed.count !== 1) throw new Refusal(403, 'There is no donor record linked to your account yet');
  await audit(req, parsed.data.open ? 'DIRECT_REQUESTS_ON' : 'DIRECT_REQUESTS_OFF', 'Donor');
  res.json({ openToRequests: parsed.data.open });
}));

// --------------------------------------------- The blood bank's overview

const MANAGE_VIEWS = ['open', 'reported', 'ended', 'removed', 'all'] as const;
const manageSchema = z.object({
  view: z.enum(MANAGE_VIEWS).default('open'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

appealsRouter.get('/manage', requireAuth, overseers, handle(async (req, res) => {
  const parsed = manageSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid list options' });
    return;
  }
  const { view, page, pageSize } = parsed.data;
  const live = liveAppeals();
  const filter: Record<(typeof MANAGE_VIEWS)[number], Prisma.AppealWhereInput> = {
    open: live,
    reported: { ...live, reports: { some: {} } },
    ended: { NOT: [live, { status: 'REMOVED' }] },
    removed: { status: 'REMOVED' },
    all: {},
  };
  const where = filter[view];
  const [total, rows, reported] = await Promise.all([
    prisma.appeal.count({ where }),
    prisma.appeal.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { ...appealInclude, postedBy: { select: { fullName: true } }, _count: { select: { reports: true } } },
    }),
    prisma.appeal.count({ where: filter.reported }),
  ]);
  res.json({
    total, page, pageSize, view, reported,
    items: rows.map((row) => ({ ...publicAppeal(row), postedByName: row.postedBy.fullName, reports: row._count.reports })),
  });
}));

// ---------------------------------------------------------- One appeal

const detailInclude = {
  offers: { orderBy: { createdAt: 'asc' }, include: { donor: true, donation: { select: { id: true, gift: { select: { id: true } } } } } },
  reports: { orderBy: { createdAt: 'desc' } },
  postedBy: { select: { fullName: true } },
  removedBy: { select: { fullName: true } },
  request: { select: { id: true, serial: true, createdAt: true } },
  check: { select: { createdAt: true } },
} satisfies Prisma.AppealInclude;
type AppealDetail = Prisma.AppealGetPayload<{ include: typeof detailInclude }>;

/**
 * One appeal for the person asking: the public part for everyone, and a
 * `viewer` part that depends entirely on who is signed in.
 *
 *   a visitor                    no viewer part at all
 *   a donor who offered          who to phone, while the appeal is open
 *   the person who posted it     the donors who offered, with their numbers
 *   the blood bank, an auditor   who posted it (the phone number masked) and the reports
 */
async function describe(row: AppealDetail, user: SessionUser | undefined) {
  const today = bankToday();
  const open = stateOf(row, today) === 'OPEN';
  const shared = publicAppeal(row, today);
  if (!user) return { ...shared, viewer: null };

  const owner = ownedBy(row, user);
  const bank = isBank(user);
  const overseer = bank || user.role === 'AUDITOR';
  const donor = user.role === 'DONOR' ? await prisma.donor.findUnique({ where: { userId: user.id } }) : null;
  const myOffer = donor ? row.offers.find((offer) => offer.donorId === donor.id) : undefined;
  // "Gave blood" can still be settled after the appeal has ended, but not on one the blood bank took down.
  const standing = row.status !== 'REMOVED';
  const myGave = myOffer && standing ? gaveForDonor(myOffer) : null;

  let whyNot: string | null;
  if (owner) whyNot = 'This is your own appeal';
  else if (user.role !== 'DONOR') whyNot = 'Offers to donate are made from a donor account';
  else if (!donor) whyNot = 'There is no donor record linked to your account yet';
  else whyNot = offerProblem(row, donor, myOffer, today);

  return {
    ...shared,
    viewer: {
      isOwner: owner,
      offer: myOffer ? { status: myOffer.status, direct: myOffer.direct, at: myOffer.createdAt, gave: myGave } : null,
      canOffer: whyNot === null,
      whyNot,
      // Who to phone: for the owner, and for a donor whose offer stands, and
      // only while the appeal is open. When it ends, the number is no longer sent.
      contact: owner || (open && myOffer?.status === 'OFFERED') ? openContact(row) : null,
      // The donors who came forward or were asked, for the person who posted the appeal.
      //   name   only once the donor has said yes. A donor who was asked
      //          directly and has not answered, or said no, stays unnamed.
      //   phone  only for an offer that stands on an open appeal.
      offers: owner
        ? row.offers.map((offer) => ({
            id: offer.id,
            status: offer.status,
            direct: offer.direct,
            at: offer.createdAt,
            name: offer.status === 'INVITED' || offer.status === 'DECLINED' ? null : offer.donor.fullName,
            bloodGroup: offer.donor.bloodGroup,
            city: offer.donor.city,
            phone: open && offer.status === 'OFFERED' ? decrypt(offer.donor.phoneEnc, 'donor.phone') : null,
            // Where "gave blood" stands. Never why a donation could not go on the donor's record: that is the donor's own business.
            gave: gaveStateOf(offer),
            donatedOn: dayString(offer.donatedOn),
            can: {
              // While the appeal is open, or later to answer a donor who says they gave.
              gave: offer.status === 'OFFERED' && standing && (row.status === 'OPEN' || offer.donorSaidAt !== null),
              notNeeded: offer.status === 'OFFERED' && row.status === 'OPEN' && offer.donorSaidAt === null,
              // Once a donation is on the donor's record, only the blood bank can change it.
              undo: (offer.status === 'DONATED' || offer.status === 'NOT_NEEDED') && row.status === 'OPEN' && !offer.donation,
            },
          }))
        : null,
      // How many more donors the owner may ask directly.
      directRequestsLeft: owner ? Math.max(0, row.unitsNeeded * DIRECT_REQUESTS_PER_BAG - row.offers.filter((offer) => offer.direct).length) : null,
      reported: row.reports.some((report) => report.userId === user.id),
      removeNote: owner || overseer ? row.removeNote : null,
      request: owner && row.request ? { id: row.request.id, number: requestNumberOf(row.request) } : null,
      moderation: overseer
        ? {
            postedByName: row.postedBy.fullName,
            contactPhone: maskPhone(openContact(row).phone),
            removedBy: row.removedBy?.fullName ?? null,
            closedAt: row.closedAt,
            reports: row.reports.map((report) => ({ reason: report.reason, note: report.note, at: report.createdAt })),
            // How the "gave blood" claims on this appeal stand. A donor who says no is worth a look.
            gave: {
              recorded: row.offers.filter((offer) => gaveStateOf(offer) === 'RECORDED').length,
              waiting: row.offers.filter((offer) => ['WAITING_FOR_DONOR', 'WAITING_FOR_OWNER', 'NOT_RECORDED'].includes(gaveStateOf(offer))).length,
              disputed: row.offers.filter((offer) => gaveStateOf(offer) === 'DONOR_SAYS_NO').length,
            },
          }
        : null,
      can: {
        edit: owner && row.status === 'OPEN',
        close: owner && row.status === 'OPEN',
        withdraw: open && myOffer?.status === 'OFFERED',
        decline: open && myOffer?.status === 'INVITED',
        // The donor's side of "gave blood": say it first, answer yes or no, or take their own word back.
        sayGave: standing && myOffer?.status === 'OFFERED' && myOffer.donorSaidAt === null,
        // Also for an offer that was marked before donations from appeals were recorded at all.
        confirmGave: standing && myOffer?.status === 'DONATED' && !myOffer.donation && myOffer.donorSaidAt === null,
        denyGave: myGave?.state === 'WAITING_FOR_DONOR' || myGave?.state === 'NOT_RECORDED',
        takeBackGave: myGave?.state === 'WAITING_FOR_OWNER',
        askDonors: owner && open,
        report: !owner && !overseer && open,
        remove: bank && row.status === 'OPEN',
        restore: bank && row.status === 'REMOVED',
      },
    },
  };
}

async function load(id: string | undefined): Promise<AppealDetail> {
  const row = id ? await prisma.appeal.findUnique({ where: { id }, include: detailInclude }) : null;
  if (!row) throw new Refusal(404, NOT_FOUND);
  return row;
}

/** Sends back the appeal as it now stands, for this person. */
const answer = async (req: Request, id: string) => describe(await load(id), req.user);

appealsRouter.get('/:id', boardLimiter, optionalAuth, handle(async (req, res) => {
  const row = await load(req.params.id);
  // An appeal the blood bank took down is gone for everyone but the person
  // who posted it and the blood bank: it answers exactly like one that never existed.
  const insider = req.user && (ownedBy(row, req.user) || isBank(req.user) || req.user.role === 'AUDITOR');
  if (row.status === 'REMOVED' && !insider) throw new Refusal(404, NOT_FOUND);
  // The answer differs per person, so nothing in between may keep a copy.
  res.set('Cache-Control', 'no-store');
  res.json(await describe(row, req.user));
}));

/** Loads an appeal for its owner, or refuses. To anyone else it does not exist. */
async function ownAppeal(req: Request): Promise<AppealDetail> {
  const row = await load(req.params.id);
  if (!ownedBy(row, req.user!)) throw new Refusal(404, NOT_FOUND);
  return row;
}

// ------------------------------------------------ The owner: change, close

const editSchema = z.object({ unitsNeeded: unitsField, urgency: urgencyField, neededBy: neededByField });

appealsRouter.patch('/:id', requireAuth, handle(async (req, res) => {
  const row = await ownAppeal(req);
  const parsed = editSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Invalid appeal details') });
    return;
  }
  const { unitsNeeded, urgency, neededBy } = parsed.data;
  const day = parseDay(neededBy);
  const problem = dateProblem(day);
  if (problem) throw new Refusal(400, problem);
  const given = progressOf(row).donated;
  if (unitsNeeded <= given) {
    throw new Refusal(400, `${given} ${given === 1 ? 'bag has' : 'bags have'} already been given. To ask for no more, close the appeal instead`);
  }
  const changed = await prisma.appeal.updateMany({ where: { id: row.id, status: 'OPEN' }, data: { unitsNeeded, urgency, neededBy: day } });
  if (changed.count !== 1) throw new Refusal(409, MOVED_ON);
  await audit(req, 'UPDATE', 'Appeal', row.id, `${unitsNeeded} bags, ${urgency}, by ${neededBy}`);
  res.json(await answer(req, row.id));
}));

const closeSchema = z.object({ outcome: z.enum(['FULFILLED', 'CLOSED'], { message: 'Say whether the blood was found' }) });

appealsRouter.post('/:id/close', requireAuth, handle(async (req, res) => {
  const row = await ownAppeal(req);
  const parsed = closeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Say whether the blood was found') });
    return;
  }
  // "Only if it is still open": two presses cannot both close it.
  const changed = await prisma.appeal.updateMany({ where: { id: row.id, status: 'OPEN' }, data: { status: parsed.data.outcome, closedAt: new Date() } });
  if (changed.count !== 1) throw new Refusal(409, MOVED_ON);
  await audit(req, parsed.data.outcome === 'FULFILLED' ? 'FULFIL' : 'CLOSE', 'Appeal', row.id);
  res.json(await answer(req, row.id));
}));

// What the owner says about a donor who offered.
//
// "Gave blood" is half of what puts a donation on the donor's record: the
// donor says the other half (see lib/appealDonations.ts). `donatedOn` is the
// day the blood was given, today when it is left out.
const gaveDayField = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the day the blood was given as year-month-day')
  .refine((value) => dayString(parseDay(value)) === value, 'That is not a real date')
  .nullish();
const markSchema = z.object({ status: z.enum(['DONATED', 'NOT_NEEDED', 'OFFERED'], { message: 'Choose what happened' }), donatedOn: gaveDayField });

/** Writes what a recorded donation needs in the log. The log names the appeal and the donor's record, never a gift code. */
async function logRecorded(req: Request, row: AppealDetail, donorId: string, recorded: Awaited<ReturnType<typeof recordIfAgreed>>) {
  if (!recorded) return;
  await audit(req, recorded.linked ? 'LINK' : 'CREATE', 'Donation', recorded.donationId, `donor ${donorId}, for appeal ${appealNumberOf(row)}, confirmed by both sides`);
  if (recorded.gift) await audit(req, 'GIFT_ISSUED', 'GiftVoucher', recorded.gift.id, `${giftNumberOf(recorded.gift)} for donor ${donorId}`);
}

appealsRouter.post('/:id/offers/:offerId/mark', requireAuth, handle(async (req, res) => {
  const row = await ownAppeal(req);
  const parsed = markSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Choose what happened') });
    return;
  }
  const to = parsed.data.status;
  const offer = row.offers.find((o) => o.id === req.params.offerId);
  if (!offer) throw new Refusal(404, 'Offer not found');
  // After the appeal has ended one thing can still be said: "yes" to a donor
  // who says they gave blood. Never on an appeal the blood bank took down.
  const answeringDonor = to === 'DONATED' && offer.donorSaidAt !== null && row.status !== 'REMOVED';
  if (row.status !== 'OPEN' && !answeringDonor) throw new Refusal(409, 'This appeal has ended');
  if (to === 'OFFERED' && offer.donation) {
    throw new Refusal(409, 'This donation is already on the donor\'s record, so it cannot be undone here. Ask the blood bank');
  }

  let data: Prisma.AppealOfferUpdateManyMutationInput;
  if (to === 'DONATED') {
    // The donor named the day already? Then that day is what is being confirmed.
    const day = offer.donorSaidAt && offer.donatedOn ? offer.donatedOn : parsed.data.donatedOn ? parseDay(parsed.data.donatedOn) : bankToday();
    const problem = offer.donorSaidAt ? null : gaveDayProblem(day, offer);
    if (problem) throw new Refusal(400, problem);
    data = { status: 'DONATED', donatedOn: day, ownerSaidAt: new Date(), donorDeniedAt: null };
  } else if (to === 'NOT_NEEDED') {
    data = { status: 'NOT_NEEDED' };
  } else {
    // Undone: the owner's word is taken back. What the donor said stays the donor's.
    data = { status: 'OFFERED', ownerSaidAt: null, donorDeniedAt: null, ...(offer.donorSaidAt ? {} : { donatedOn: null }) };
  }
  // "Gave blood" and "not needed" are said about an offer that stands.
  // Either can be undone. An offer the donor took back is the donor's to change.
  const from = to === 'OFFERED' ? (['DONATED', 'NOT_NEEDED'] as const) : (['OFFERED'] as const);
  const recorded = await prisma.$transaction(async (tx) => {
    const changed = await tx.appealOffer.updateMany({ where: { id: offer.id, status: { in: [...from] }, donation: null }, data });
    if (changed.count !== 1) throw new Refusal(409, MOVED_ON);
    // The last bag found: the appeal closes itself and leaves the board.
    const given = await tx.appealOffer.count({ where: { appealId: row.id, status: 'DONATED' } });
    if (given >= row.unitsNeeded) {
      await tx.appeal.updateMany({ where: { id: row.id, status: 'OPEN' }, data: { status: 'FULFILLED', closedAt: new Date() } });
    }
    // The donor had said so first: with this second "yes" it goes on their record.
    return to === 'DONATED' ? recordIfAgreed(tx, offer.id) : null;
  });
  await audit(req, `OFFER_${to}`, 'Appeal', row.id);
  await logRecorded(req, row, offer.donorId, recorded);
  res.json(await answer(req, row.id));
}));

// ------------------------------------------- A donor: "I gave blood", or not
//
// The donor's half. Either an answer to the person who posted the appeal
// ("this donor gave blood": yes, or no), or said first by the donor, to be
// confirmed by that person.

const gaveSchema = z.object({
  donatedOn: gaveDayField,
  confirm: ticked('Tick the box to confirm that you gave blood'),
});

/** The signed-in donor's own offer on an appeal that still stands. */
async function ownOffer(req: Request) {
  const donor = await prisma.donor.findUnique({ where: { userId: req.user!.id } });
  const row = await load(req.params.id);
  // To a donor, an appeal the blood bank took down does not exist. Nothing is confirmed on it.
  if (row.status === 'REMOVED') throw new Refusal(404, NOT_FOUND);
  const offer = donor ? row.offers.find((o) => o.donorId === donor.id) : undefined;
  if (!donor || !offer) throw new Refusal(409, 'You have not offered to donate for this appeal');
  return { row, donor, offer };
}

appealsRouter.post('/:id/offers/gave', requireAuth, requireRole('DONOR'), offerLimiter, handle(async (req, res) => {
  const parsed = gaveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Tick the box first') });
    return;
  }
  const { row, donor, offer } = await ownOffer(req);
  if (offer.donation) throw new Refusal(409, 'This donation is already on your record');
  if (offer.status === 'DONATED' && offer.donorSaidAt) throw new Refusal(409, 'You have already confirmed this donation');

  if (offer.status === 'DONATED') {
    // The person who posted the appeal said it first, and named the day. This is the donor's yes.
    const recorded = await prisma.$transaction(async (tx) => {
      const changed = await tx.appealOffer.updateMany({
        // "Not said yet" is part of the condition, so of several presses at once only one goes through.
        where: { id: offer.id, status: 'DONATED', donorSaidAt: null, donation: null },
        // An offer marked before donations from appeals were recorded has no day yet: the donor names it.
        data: { donorSaidAt: new Date(), donorDeniedAt: null, ...(offer.ownerSaidAt ? {} : { ownerSaidAt: offer.updatedAt, donatedOn: bankToday(offer.updatedAt) }) },
      });
      if (changed.count !== 1) throw new Refusal(409, MOVED_ON);
      return recordIfAgreed(tx, offer.id);
    });
    await audit(req, 'DONATION_CONFIRMED', 'Appeal', row.id, recorded ? 'put on the donor\'s record' : 'not put on the record: the donation rules do not allow it');
    await logRecorded(req, row, donor.id, recorded);
  } else if (offer.status === 'OFFERED') {
    // Said first by the donor. It waits for the person who posted the appeal.
    if (offer.donorSaidAt) throw new Refusal(409, 'You have already said that you gave blood. The person who posted the appeal has been asked to confirm it');
    const day = parsed.data.donatedOn ? parseDay(parsed.data.donatedOn) : bankToday();
    const problem = gaveDayProblem(day, offer) ?? recordProblem(donor, day);
    if (problem) throw new Refusal(422, problem);
    const changed = await prisma.appealOffer.updateMany({ where: { id: offer.id, status: 'OFFERED', donorSaidAt: null }, data: { donorSaidAt: new Date(), donatedOn: day } });
    if (changed.count !== 1) throw new Refusal(409, MOVED_ON);
    await audit(req, 'DONATION_CLAIMED', 'Appeal', row.id);
  } else {
    throw new Refusal(409, 'Your offer on this appeal no longer stands');
  }
  res.json(await answer(req, row.id));
}));

// "No, I did not give blood", or taking back the donor's own "I gave blood".
appealsRouter.post('/:id/offers/not-given', requireAuth, requireRole('DONOR'), handle(async (req, res) => {
  const { row, offer } = await ownOffer(req);
  if (offer.donation) throw new Refusal(409, 'This donation is already on your record. If that is wrong, speak to the blood bank');
  if (offer.status === 'DONATED') {
    const changed = await prisma.appealOffer.updateMany({ where: { id: offer.id, status: 'DONATED', donation: null }, data: { donorDeniedAt: new Date(), donorSaidAt: null } });
    if (changed.count !== 1) throw new Refusal(409, MOVED_ON);
    await audit(req, 'DONATION_DENIED', 'Appeal', row.id);
  } else if (offer.status === 'OFFERED' && offer.donorSaidAt) {
    const changed = await prisma.appealOffer.updateMany({ where: { id: offer.id, status: 'OFFERED' }, data: { donorSaidAt: null, donatedOn: null } });
    if (changed.count !== 1) throw new Refusal(409, MOVED_ON);
    await audit(req, 'DONATION_CLAIM_WITHDRAWN', 'Appeal', row.id);
  } else {
    throw new Refusal(409, 'There is nothing waiting for your answer on this appeal');
  }
  res.json(await answer(req, row.id));
}));

// ------------------------------------------------- A donor: "I can donate"

const offerSchema = z.object({
  agree: ticked('Tick the box to share your name and phone number with the person who posted this appeal'),
});

appealsRouter.post('/:id/offers', requireAuth, requireRole('DONOR'), offerLimiter, handle(async (req, res) => {
  const user = req.user!;
  const parsed = offerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Tick the box first') });
    return;
  }
  const donor = await prisma.donor.findUnique({ where: { userId: user.id } });
  if (!donor) throw new Refusal(403, 'There is no donor record linked to your account yet');
  const row = await load(req.params.id);
  if (row.status === 'REMOVED') throw new Refusal(404, NOT_FOUND);
  if (ownedBy(row, user)) throw new Refusal(403, 'This is your own appeal');
  const existing = row.offers.find((offer) => offer.donorId === donor.id);
  const problem = offerProblem(row, donor, existing);
  if (problem) throw new Refusal(409, problem);

  // An offer shows the donor a phone number, so a donor may hold only a few at once.
  const standing = await prisma.appealOffer.count({ where: { donorId: donor.id, status: 'OFFERED', appeal: liveAppeals() } });
  if (standing >= MAX_OPEN_OFFERS_PER_DONOR) {
    throw new Refusal(409, `You have offered on ${standing} appeals already. Donate for one, or take an offer back, before offering again`);
  }
  // The same step answers "yes" to a direct request: the row is already there, waiting.
  await prisma.appealOffer.upsert({
    where: { appealId_donorId: { appealId: row.id, donorId: donor.id } },
    create: { appealId: row.id, donorId: donor.id, userId: user.id },
    update: { status: 'OFFERED', userId: user.id },
  });
  // From here on two people can see each other's number. The log records that it happened, and when.
  await audit(req, existing?.status === 'INVITED' ? 'DIRECT_REQUEST_ACCEPTED' : 'OFFER', 'Appeal', row.id, 'contact details shared both ways');
  res.status(201).json(await answer(req, row.id));
}));

appealsRouter.post('/:id/offers/withdraw', requireAuth, requireRole('DONOR'), handle(async (req, res) => {
  const donor = await prisma.donor.findUnique({ where: { userId: req.user!.id }, select: { id: true } });
  const row = await load(req.params.id);
  const changed = donor
    ? await prisma.appealOffer.updateMany({ where: { appealId: row.id, donorId: donor.id, status: 'OFFERED' }, data: { status: 'WITHDRAWN', donorSaidAt: null, donatedOn: null } })
    : { count: 0 };
  if (changed.count !== 1) throw new Refusal(409, 'You have no open offer on this appeal');
  await audit(req, 'OFFER_WITHDRAWN', 'Appeal', row.id);
  res.json(await answer(req, row.id));
}));

// "No, thank you" to a direct request. The person who asked learns that a donor declined, not who.
appealsRouter.post('/:id/offers/decline', requireAuth, requireRole('DONOR'), handle(async (req, res) => {
  const donor = await prisma.donor.findUnique({ where: { userId: req.user!.id }, select: { id: true } });
  const row = await load(req.params.id);
  const changed = donor
    ? await prisma.appealOffer.updateMany({ where: { appealId: row.id, donorId: donor.id, status: 'INVITED' }, data: { status: 'DECLINED' } })
    : { count: 0 };
  if (changed.count !== 1) throw new Refusal(409, 'There is no request waiting for your answer on this appeal');
  await audit(req, 'DIRECT_REQUEST_DECLINED', 'Appeal', row.id);
  res.json(await answer(req, row.id));
}));

// ------------------------------------- Direct requests: ask a donor directly
//
// The person who posted an appeal may look for matching donors and ask one
// directly. What keeps that safe:
//   - Only donors who switched "people may ask me directly" on are shown.
//   - They are shown by blood group and city, with no name, number or id.
//   - Only donors who could really give: a blood group that suits the
//     patient, old enough, and long enough since their last donation.
//   - The number of direct requests per appeal is capped, and a donor with
//     several unanswered requests is left alone until they answer.

const SHOWN_AT_ONCE = 12;

/** The donors the owner of this appeal may ask directly right now, best match first. */
async function matchingDonors(row: AppealDetail, city: string | undefined) {
  const today = bankToday();
  const groups = BLOOD_GROUPS.filter((group) => isBloodGroup(row.bloodGroup) && canGiveTo(group, row.bloodGroup));
  const found = await prisma.donor.findMany({
    where: {
      openToRequests: true,
      bloodGroup: { in: groups },
      // Not someone who already offered or was already asked, and not the person who posted it.
      id: { notIn: row.offers.map((offer) => offer.donorId) },
      AND: [{ userId: { not: null } }, { userId: { not: row.postedById } }],
      OR: [{ lastDonationAt: null }, { lastDonationAt: { lte: addDays(today, -MIN_DAYS_BETWEEN_DONATIONS) } }],
      ...(city ? { city } : {}),
    },
    include: {
      _count: { select: { donations: true } },
      offers: { where: { status: 'INVITED', appeal: liveAppeals(today) }, select: { id: true } },
    },
    take: 300,
  });
  return found
    .filter((donor) => donor.offers.length < MAX_WAITING_REQUESTS_PER_DONOR && eligibility(dateOfBirthOf(donor), donor.lastDonationAt).eligible)
    .map((donor) => ({
      donor,
      sameCity: donor.city === row.city,
      sameGroup: donor.bloodGroup === row.bloodGroup,
    }))
    // In the patient's city first, then the patient's own blood group, then whoever has waited longest since giving.
    .sort((a, b) =>
      Number(b.sameCity) - Number(a.sameCity) ||
      Number(b.sameGroup) - Number(a.sameGroup) ||
      (a.donor.lastDonationAt?.getTime() ?? 0) - (b.donor.lastDonationAt?.getTime() ?? 0) ||
      a.donor.id.localeCompare(b.donor.id));
}

/** Why the owner cannot send another direct request for this appeal, or null. */
function directRequestProblem(row: AppealDetail): string | null {
  if (stateOf(row) !== 'OPEN') return 'This appeal has ended';
  if (!progressOf(row).takingOffers) return 'You already have enough donors to phone. Ask more when you have heard from them';
  const sent = row.offers.filter((offer) => offer.direct).length;
  const max = row.unitsNeeded * DIRECT_REQUESTS_PER_BAG;
  return sent >= max ? `You have asked ${sent} donors directly, which is the most for this appeal` : null;
}

const donorsSchema = z.object({ city: z.string().trim().min(1).max(60).optional() });

appealsRouter.get('/:id/donors', requireAuth, handle(async (req, res) => {
  const row = await ownAppeal(req);
  const parsed = donorsSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid list options' });
    return;
  }
  const problem = directRequestProblem(row);
  const matches = problem ? [] : await matchingDonors(row, parsed.data.city);
  res.set('Cache-Control', 'no-store');
  res.json({
    canAsk: problem === null,
    whyNot: problem,
    total: matches.length,
    // Read the list of fields: nothing here says who the donor is.
    donors: matches.slice(0, SHOWN_AT_ONCE).map(({ donor, sameCity, sameGroup }) => ({
      handle: donorHandle(row.id, donor.id),
      bloodGroup: donor.bloodGroup,
      city: donor.city,
      sameCity,
      sameGroup,
      experience: experienceOf(donor._count.donations),
    })),
  });
}));

const askSchema = z.object({ handle: z.string({ message: 'Choose a donor from the list' }).trim().min(1).max(64) });

appealsRouter.post('/:id/donors/ask', requireAuth, offerLimiter, handle(async (req, res) => {
  const row = await ownAppeal(req);
  const parsed = askSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Choose a donor from the list') });
    return;
  }
  const problem = directRequestProblem(row);
  if (problem) throw new Refusal(409, problem);
  // The handle is looked up among the donors who match right now. One that
  // was made up, or belongs to another appeal, or to a donor who has since
  // switched direct requests off, finds nobody.
  const match = (await matchingDonors(row, undefined)).find(({ donor }) => donorHandle(row.id, donor.id) === parsed.data.handle);
  if (!match) throw new Refusal(409, 'This donor is no longer available. Choose another from the list');
  // skipDuplicates: if the donor offered by themselves in this same moment, their offer stands and nothing is added.
  await prisma.appealOffer.createMany({
    data: [{ appealId: row.id, donorId: match.donor.id, userId: match.donor.userId!, status: 'INVITED', direct: true }],
    skipDuplicates: true,
  });
  await audit(req, 'DIRECT_REQUEST', 'Appeal', row.id);
  res.status(201).json(await answer(req, row.id));
}));

// ------------------------------------------- Anyone signed in: report it

const reportSchema = z.object({
  reason: z.enum(REPORT_REASONS, { message: 'Choose what is wrong' }),
  note: z.string().trim().max(300, 'Keep the note under 300 characters').nullish(),
});

appealsRouter.post('/:id/report', requireAuth, reportLimiter, handle(async (req, res) => {
  const user = req.user!;
  const parsed = reportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Choose what is wrong') });
    return;
  }
  const row = await load(req.params.id);
  if (row.status === 'REMOVED') throw new Refusal(404, NOT_FOUND);
  if (ownedBy(row, user)) throw new Refusal(403, 'This is your own appeal. You can close it instead');
  if (stateOf(row) !== 'OPEN') throw new Refusal(409, 'This appeal has already ended');
  if (row.reports.some((report) => report.userId === user.id)) throw new Refusal(409, 'You have already reported this appeal. The blood bank will look at it');
  await prisma.appealReport.create({ data: { appealId: row.id, userId: user.id, reason: parsed.data.reason, note: parsed.data.note || null } });
  await audit(req, 'REPORT', 'Appeal', row.id, parsed.data.reason);
  res.status(201).json(await answer(req, row.id));
}));

// ------------------------------------------- The blood bank: take it down

const removeSchema = z.object({
  reason: z
    .string({ message: 'Give a short reason' })
    .trim()
    .min(5, 'Give a short reason, so the person who posted the appeal knows why')
    .max(300, 'Keep the reason under 300 characters'),
});

appealsRouter.post('/:id/remove', requireAuth, bankOnly, handle(async (req, res) => {
  const parsed = removeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Give a short reason') });
    return;
  }
  const row = await load(req.params.id);
  const changed = await prisma.appeal.updateMany({
    where: { id: row.id, status: 'OPEN' },
    data: { status: 'REMOVED', removeNote: parsed.data.reason, removedById: req.user!.id, closedAt: new Date() },
  });
  if (changed.count !== 1) throw new Refusal(409, MOVED_ON);
  await audit(req, 'REMOVE', 'Appeal', row.id, parsed.data.reason);
  res.json(await answer(req, row.id));
}));

// For a wrong click: the appeal goes back on the board as it was.
appealsRouter.post('/:id/restore', requireAuth, bankOnly, handle(async (req, res) => {
  const row = await load(req.params.id);
  const changed = await prisma.appeal.updateMany({
    where: { id: row.id, status: 'REMOVED' },
    data: { status: 'OPEN', removeNote: null, removedById: null, closedAt: null },
  });
  if (changed.count !== 1) throw new Refusal(409, MOVED_ON);
  await audit(req, 'RESTORE', 'Appeal', row.id);
  res.json(await answer(req, row.id));
}));
