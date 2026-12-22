// Donor registry for staff: search, view one person, register someone at the
// counter, record a donation, and help a donor who is locked out.
import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { audit } from '../lib/audit.js';
import { codeFingerprint, newResetCode, RESET_CODE_MINUTES } from '../lib/credentials.js';
import { dateOfBirthOf, donationView, donationWithUnit, donorDetail, donorSummary, newDonorData } from '../lib/donorRecord.js';
import { GIFT, giftNumberOf, issueGift } from '../lib/gifts.js';
import { firstProblem, handle } from '../lib/http.js';
import { CNIC_PATTERN, isActive, lookupCitizen } from '../lib/nadra.js';
import { cnicFingerprint, maskEmail } from '../lib/pii.js';
import { DONATION_VOLUME_ML, eligibility, isDonorAge, MIN_HEMOGLOBIN } from '../lib/rules.js';
import { isPastShelfLife, newUnitData } from '../lib/stock.js';
import { BLOOD_GROUPS, bloodGroupField, cnicField, pastDateField, phoneField } from '../lib/validation.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export { BLOOD_GROUPS };
export const donorsRouter = Router();
donorsRouter.use(requireAuth);

// Who may read donor records, and who may add to them.
const canRead = requireRole('SUPER_ADMIN', 'BANK_STAFF', 'LAB_TECH', 'AUDITOR');
const canWrite = requireRole('SUPER_ADMIN', 'BANK_STAFF');
// Who sees a full CNIC, phone number and address. Lab technicians and
// auditors do their work without them, so they get the masked versions.
const seesFullDetails = (role: string): boolean => role === 'SUPER_ADMIN' || role === 'BANK_STAFF';

const listSchema = z.object({
  search: z.string().trim().max(100).optional(),
  bloodGroup: z.enum(BLOOD_GROUPS).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

/** "3520212345671" and "35202-1234567-1" are the same CNIC. Returns the dashed form, or null. */
function asCnic(text: string): string | null {
  const digits = text.replace(/-/g, '');
  return /^\d{13}$/.test(digits) ? `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}` : null;
}

donorsRouter.get('/', canRead, handle(async (req, res) => {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid search options' });
    return;
  }
  const { search, bloodGroup, page, pageSize } = parsed.data;

  // CNICs are stored encrypted, so they cannot be searched piece by piece.
  // A complete CNIC is turned into its fingerprint and matched exactly.
  // Anything else is treated as part of a name or city.
  //
  // Prisma builds a parameterized query from this object, so whatever the
  // user types in the search box is always treated as data, never as SQL.
  const cnic = search ? asCnic(search) : null;
  const where: Prisma.DonorWhereInput = {
    ...(bloodGroup ? { bloodGroup } : {}),
    ...(cnic
      ? { cnicHash: cnicFingerprint(cnic) }
      : search
        ? {
            OR: [
              { fullName: { contains: search, mode: 'insensitive' } },
              { city: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.donor.count({ where }),
    prisma.donor.findMany({
      where,
      // Newest first. Rows added in the same instant (the demo data) fall back
      // to name order, so the pages always come out the same way.
      orderBy: [{ createdAt: 'desc' }, { fullName: 'asc' }, { id: 'asc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  if (cnic) await audit(req, 'CNIC_SEARCH', 'Donor', rows[0]?.id, total ? 'found' : 'not found');
  res.json({ total, page, pageSize, items: rows.map(donorSummary) });
}));

donorsRouter.get('/stats', canRead, handle(async (_req, res) => {
  const groups = await prisma.donor.groupBy({ by: ['bloodGroup'], _count: { _all: true } });
  const counts: Record<string, number> = Object.fromEntries(BLOOD_GROUPS.map((g) => [g, 0]));
  let notKnown = 0;
  for (const g of groups) {
    if (g.bloodGroup && g.bloodGroup in counts) counts[g.bloodGroup] = g._count._all;
    else notKnown += g._count._all;
  }
  res.json({ total: groups.reduce((sum, g) => sum + g._count._all, 0), byBloodGroup: counts, notKnown });
}));

// Looks a CNIC up in the ID service so the form can fill itself in.
donorsRouter.get('/verify-cnic/:cnic', canWrite, handle(async (req, res) => {
  const cnic = req.params.cnic ?? '';
  if (!CNIC_PATTERN.test(cnic)) {
    res.status(400).json({ error: 'CNIC must look like 12345-1234567-1' });
    return;
  }
  const existing = await prisma.donor.findUnique({ where: { cnicHash: cnicFingerprint(cnic) }, select: { id: true } });
  if (existing) {
    res.status(409).json({ error: 'A donor with this CNIC is already registered', donorId: existing.id });
    return;
  }
  let citizen;
  try {
    citizen = await lookupCitizen(cnic);
  } catch {
    res.status(502).json({ error: 'The ID service is not answering. Try again shortly' });
    return;
  }
  await audit(req, 'CNIC_LOOKUP', 'Citizen', undefined, !citizen ? 'not found' : isActive(citizen) ? 'found' : 'not active');
  if (!citizen) {
    res.status(404).json({ error: 'The ID service has no record of this CNIC' });
    return;
  }
  if (!isActive(citizen)) {
    res.status(422).json({ error: 'The ID service does not list this CNIC as active' });
    return;
  }
  // Only what the form shows. The card's issue date is how people prove who
  // they are online, so it is not passed on.
  const { cnicIssueDate: _issue, cnicExpiryDate: _expiry, status: _status, ...shown } = citizen;
  res.json(shown);
}));

donorsRouter.get('/:id', canRead, handle(async (req, res) => {
  const donor = await prisma.donor.findUnique({
    where: { id: req.params.id },
    include: {
      user: { select: { email: true } },
      donations: {
        orderBy: { donatedAt: 'desc' },
        include: { recordedBy: { select: { fullName: true } }, unit: { select: { id: true, status: true } } },
      },
    },
  });
  if (!donor) {
    res.status(404).json({ error: 'Donor not found' });
    return;
  }
  const full = seesFullDetails(req.user!.role);
  await audit(req, 'VIEW', 'Donor', donor.id, full ? 'full details' : 'masked details');
  res.json({
    ...donorDetail(donor, full),
    // Enough for staff to confirm "yes, that is my email" with the person.
    accountEmail: donor.user ? maskEmail(donor.user.email) : null,
    donations: donor.donations.map(donationWithUnit),
  });
}));

const createSchema = z.object({
  cnic: cnicField,
  bloodGroup: bloodGroupField,
  phone: phoneField,
});

donorsRouter.post('/', canWrite, handle(async (req, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Invalid donor details') });
    return;
  }
  const { cnic, bloodGroup, phone } = parsed.data;

  // Identity details always come from the ID service, never from the form,
  // so staff cannot register a donor under a made-up name.
  let citizen;
  try {
    citizen = await lookupCitizen(cnic);
  } catch {
    res.status(502).json({ error: 'The ID service is not answering. Try again shortly' });
    return;
  }
  if (!citizen) {
    res.status(422).json({ error: 'The ID service has no record of this CNIC' });
    return;
  }
  if (!isActive(citizen)) {
    res.status(422).json({ error: 'The ID service does not list this CNIC as active' });
    return;
  }
  if (!isDonorAge(citizen.dateOfBirth)) {
    res.status(422).json({ error: 'Donors must be between 18 and 65 years old' });
    return;
  }

  try {
    const donor = await prisma.donor.create({
      data: { ...newDonorData(citizen, phone, bloodGroup), createdById: req.user!.id },
    });
    await audit(req, 'CREATE', 'Donor', donor.id);
    res.status(201).json(donorDetail(donor, true));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      res.status(409).json({ error: 'A donor with this CNIC is already registered' });
      return;
    }
    throw error;
  }
}));

// --------------------------------------------------------------- Donations

const donationSchema = z.object({
  donatedAt: pastDateField('donation date'),
  volumeMl: z.coerce
    .number({ message: 'Enter the volume in millilitres' })
    .int('Enter the volume as a whole number of millilitres')
    .min(DONATION_VOLUME_ML.min, `A donation is between ${DONATION_VOLUME_ML.min} and ${DONATION_VOLUME_ML.max} ml`)
    .max(DONATION_VOLUME_ML.max, `A donation is between ${DONATION_VOLUME_ML.min} and ${DONATION_VOLUME_ML.max} ml`),
  hemoglobin: z.coerce
    .number({ message: 'Enter the haemoglobin as a number, for example 13.5' })
    .min(3, 'That haemoglobin value is not realistic')
    .max(25, 'That haemoglobin value is not realistic')
    .nullish(),
  location: z.string({ message: 'Enter where the blood was given' }).trim().min(2, 'Enter where the blood was given').max(120),
  bloodGroup: bloodGroupField.nullish(),
  notes: z.string().trim().max(500, 'Keep the notes under 500 characters').nullish(),
});

donorsRouter.post('/:id/donations', canWrite, handle(async (req, res) => {
  const parsed = donationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Invalid donation details') });
    return;
  }
  const { donatedAt, volumeMl, hemoglobin, location, bloodGroup, notes } = parsed.data;
  const day = new Date(`${donatedAt}T00:00:00Z`);

  const donor = await prisma.donor.findUnique({ where: { id: req.params.id } });
  if (!donor) {
    res.status(404).json({ error: 'Donor not found' });
    return;
  }
  if (!donor.bloodGroup && !bloodGroup) {
    res.status(400).json({ error: 'This donor has no blood group on record yet. Choose the tested blood group' });
    return;
  }
  if (donor.lastDonationAt && day <= donor.lastDonationAt) {
    res.status(422).json({ error: 'A later donation is already on record. Donations are entered in date order' });
    return;
  }
  const check = eligibility(dateOfBirthOf(donor), donor.lastDonationAt, day);
  if (!check.eligible) {
    res.status(422).json({ error: check.reason });
    return;
  }
  if (hemoglobin != null && hemoglobin < MIN_HEMOGLOBIN) {
    res.status(422).json({ error: `Haemoglobin is below ${MIN_HEMOGLOBIN} g/dL. This person should not donate today` });
    return;
  }

  // All the writes succeed or none does, so the donor's "last donation" date
  // can never disagree with the list of donations, and a donation can never
  // be on record without its bag.
  const bagGroup = donor.bloodGroup ?? bloodGroup!;
  const donation = await prisma.$transaction(async (tx) => {
    const created = await tx.donation.create({
      data: {
        donorId: donor.id, donatedAt: day, volumeMl, hemoglobin: hemoglobin ?? null, location,
        notes: notes || null, recordedById: req.user!.id,
      },
      include: { recordedBy: { select: { fullName: true } } },
    });
    await tx.donor.update({ where: { id: donor.id }, data: { lastDonationAt: day, bloodGroup: bagGroup } });
    // The bag goes into quarantine until the lab has tested it. A donation
    // typed in from an old paper record, already past its shelf life, is
    // history only: there is no bag to put in the fridge.
    const inStock = !isPastShelfLife(day);
    if (inStock) await tx.bloodUnit.create({ data: newUnitData(created, bagGroup) });
    // The thank-you gift, for a donation given in the last few days.
    const gift = await issueGift(tx, created);
    return { ...created, inStock, gift };
  });
  await audit(req, 'CREATE', 'Donation', donation.id, `donor ${donor.id}`);
  const { gift } = donation;
  if (gift) await audit(req, 'GIFT_ISSUED', 'GiftVoucher', gift.voucher.id, `${giftNumberOf(gift.voucher)} for donor ${donor.id}`);
  res.status(201).json({
    ...donationView(donation),
    inStock: donation.inStock,
    gift: gift && {
      number: giftNumberOf(gift.voucher),
      label: GIFT.label,
      valueRupees: GIFT.valueRupees,
      expiresOn: gift.voucher.expiresOn.toISOString().slice(0, 10),
      // The code works like cash. A donor with an online account finds it
      // there, so staff are not shown it. For a donor without one, staff see
      // it this once, to write on the thank-you card.
      code: donor.userId ? null : gift.code,
    },
  });
}));

// ------------------------------------------------ Help for a locked-out donor
//
// A donor who has lost both their password and their recovery code comes to
// the blood bank with their CNIC card. Staff check the card and the person,
// then issue a short code that works once, for 15 minutes. The donor uses it
// on the "Forgot password" page together with their card details. Staff
// never see or choose the password, and the log records who issued the code.
donorsRouter.post('/:id/reset-code', canWrite, handle(async (req, res) => {
  const donor = await prisma.donor.findUnique({ where: { id: req.params.id }, include: { user: true } });
  if (!donor) {
    res.status(404).json({ error: 'Donor not found' });
    return;
  }
  if (!donor.user?.cnicHash) {
    res.status(409).json({ error: 'This donor has not created an online account yet' });
    return;
  }
  const code = newResetCode();
  const expiresAt = new Date(Date.now() + RESET_CODE_MINUTES * 60 * 1000);
  await prisma.user.update({
    where: { id: donor.user.id },
    data: { resetCodeHash: codeFingerprint(code, donor.user.cnicHash), resetCodeExpiresAt: expiresAt },
  });
  await audit(req, 'RESET_CODE_ISSUED', 'User', donor.user.id, `for donor ${donor.id}`);
  res.status(201).json({ code, expiresAt, validMinutes: RESET_CODE_MINUTES });
}));
