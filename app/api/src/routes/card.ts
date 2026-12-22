// The digital donor card.
//
// A donor opens their card on their phone: a QR code and a few words. At
// the donation desk, staff scan the code and the donor's record and today's
// appointment come up, without anyone spelling a name or reading a CNIC
// aloud in a waiting room.
//
// What is inside the QR code, and why it is safe to show, is explained in
// lib/donorCard.ts.
import { Router } from 'express';
import { Prisma, type Donor, type DonorCard } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { OPEN_VISIT, settleVisits, visitInclude, visitView } from '../lib/appointments.js';
import { audit } from '../lib/audit.js';
import { dayString } from '../lib/dates.js';
import { cardCode, cardReference, newCardId, readCardCode } from '../lib/donorCard.js';
import { donorDetail } from '../lib/donorRecord.js';
import { handle, limiter, Refusal } from '../lib/http.js';
import { rewardsFor } from '../lib/rewards.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const cardRouter = Router();
cardRouter.use(requireAuth);

const donorOnly = requireRole('DONOR');
const deskOnly = requireRole('BANK_STAFF', 'SUPER_ADMIN');

// Replacing a card is rare. A handful an hour is plenty for an honest
// donor, and too few to be of use to anyone trying to churn out cards.
const replaceLimiter = limiter(5, 60, 'Too many new cards in a short time. Try again in an hour');
// A busy desk scans a donor every minute or two. This leaves room for that
// and still stops a signed-in account from trying codes by the thousand.
const scanLimiter = limiter(120, 15, 'Too many scans in a short time. Try again in a few minutes');

async function ownDonor(userId: string): Promise<Donor> {
  const donor = await prisma.donor.findUnique({ where: { userId } });
  if (!donor) throw new Refusal(404, 'There is no donor record linked to this account yet');
  return donor;
}

/**
 * What is printed on the card. Kept to what a person would not mind a
 * stranger in the queue reading over their shoulder: no CNIC, no date of
 * birth, no phone number, no address.
 */
async function cardView(card: DonorCard, donor: Donor) {
  const rewards = await rewardsFor(donor.id);
  // A person can have given blood before their record was entered here, so the earlier of the two years counts.
  const firstYear = Math.min(donor.createdAt.getUTCFullYear(), ...(rewards?.history ?? []).map((line) => new Date(line.on).getUTCFullYear()));
  return {
    code: cardCode(card.id),
    reference: cardReference(card.id),
    issuedAt: card.issuedAt,
    lastScannedAt: card.lastScannedAt,
    holder: {
      fullName: donor.fullName,
      bloodGroup: donor.bloodGroup,
      city: donor.city,
      donorSince: firstYear,
      donations: rewards?.donations ?? 0,
      level: rewards?.level.name ?? null,
    },
  };
}

/** The donor's current card. The first time anyone asks, it is made. */
async function currentCard(donor: Donor): Promise<DonorCard> {
  const existing = await prisma.donorCard.findUnique({ where: { currentFor: donor.id } });
  if (existing) return existing;
  try {
    return await prisma.donorCard.create({ data: { id: newCardId(), donorId: donor.id, currentFor: donor.id } });
  } catch (error) {
    // Two tabs asked at the same moment and the other one made the card.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return prisma.donorCard.findUniqueOrThrow({ where: { currentFor: donor.id } });
    }
    throw error;
  }
}

cardRouter.get('/', donorOnly, handle(async (req, res) => {
  const donor = await ownDonor(req.user!.id);
  const card = await currentCard(donor);
  // The code is as good as the card itself, so no browser or proxy keeps a copy.
  res.set('Cache-Control', 'no-store');
  res.json(await cardView(card, donor));
}));

// A new card for a donor who lost their phone or shared a picture of the
// card by mistake. The old card stops working in the same step.
cardRouter.post('/replace', donorOnly, replaceLimiter, handle(async (req, res) => {
  const donor = await ownDonor(req.user!.id);
  const now = new Date();
  const [, card] = await prisma.$transaction([
    prisma.donorCard.updateMany({ where: { currentFor: donor.id }, data: { currentFor: null, replacedAt: now } }),
    prisma.donorCard.create({ data: { id: newCardId(), donorId: donor.id, currentFor: donor.id } }),
  ]);
  await audit(req, 'CARD_REPLACED', 'Donor', donor.id);
  res.set('Cache-Control', 'no-store');
  res.status(201).json(await cardView(card, donor));
}));

// ------------------------------------------------------------- At the desk

const scanSchema = z.object({ code: z.string({ message: 'Scan a donor card' }).trim().min(1, 'Scan a donor card').max(200, 'That is not a PCBB donor card') });

const NOT_A_CARD = 'That is not a PCBB donor card. Ask the donor to open their card in PCBB, or find them by CNIC';

cardRouter.post('/scan', deskOnly, scanLimiter, handle(async (req, res) => {
  const parsed = scanSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Scan a donor card' });
    return;
  }
  const cardId = readCardCode(parsed.data.code);
  const card = cardId ? await prisma.donorCard.findUnique({ where: { id: cardId }, include: { donor: true } }) : null;
  if (!card) {
    // Never the scanned text itself: a wrong code may be something private
    // from another app's QR code.
    await audit(req, 'CARD_SCAN', 'DonorCard', undefined, 'refused: not a PCBB donor card');
    res.status(422).json({ error: NOT_A_CARD });
    return;
  }
  if (card.replacedAt) {
    await audit(req, 'CARD_SCAN', 'Donor', card.donorId, 'refused: the card was replaced');
    res.status(409).json({ error: `This card was replaced on ${dayString(card.replacedAt)} and no longer works. Ask the donor to open their current card in PCBB` });
    return;
  }

  await settleVisits();
  const [visit, rewards] = await Promise.all([
    prisma.appointment.findFirst({ where: { donorId: card.donorId, status: { in: OPEN_VISIT } }, include: visitInclude }),
    rewardsFor(card.donorId),
    prisma.donorCard.update({ where: { id: card.id }, data: { lastScannedAt: new Date() } }),
  ]);
  await audit(req, 'CARD_SCAN', 'Donor', card.donorId, 'accepted');
  res.json({
    // The masked details: enough to compare with the person and their CNIC
    // card. The full record is one click away for staff, and that view is
    // logged separately.
    donor: donorDetail(card.donor, false),
    donations: rewards?.donations ?? 0,
    level: rewards?.level.name ?? null,
    visit: visit ? visitView(visit, req.user!) : null,
  });
}));
