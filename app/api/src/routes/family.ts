// The family circle: a person keeps the blood groups of the people close to
// them, and when one of them needs blood, sees at once who could give.
//
// It is a private notebook. Every row belongs to the account that wrote it,
// every query here is tied to that account, and no route lets anyone else
// read it: not staff, not the auditor, not the administrator. The names
// are encrypted in the database like the other personal data.
import { Router } from 'express';
import type { FamilyMember } from '@prisma/client';
import { z } from 'zod';
import { audit } from '../lib/audit.js';
import { knownCity, KNOWN_CITIES } from '../lib/cities.js';
import { canGiveTo, supplyOrder, type BloodGroup } from '../lib/compatibility.js';
import { bankToday } from '../lib/dates.js';
import { citiesNear, findDonors } from '../lib/donorMatch.js';
import { firstProblem, handle, limiter } from '../lib/http.js';
import { FAMILY_RELATIONS, MAX_FAMILY_MEMBERS, SMALL_COUNT } from '../lib/matchRules.js';
import { decrypt, encrypt } from '../lib/pii.js';
import { prisma } from '../lib/prisma.js';
import { eligibility } from '../lib/rules.js';
import { stockByGroup } from '../lib/stock.js';
import { bloodGroupField } from '../lib/validation.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const familyRouter = Router();
// For people's own accounts. Staff accounts are for work and hold no circle.
familyRouter.use(requireAuth, requireRole('DONOR'));

const NAME_LABEL = 'family.name';
const NOT_FOUND = 'This person is not in your circle';

function memberView(row: FamilyMember) {
  return {
    id: row.id,
    name: decrypt(row.nameEnc, NAME_LABEL),
    relation: row.relation,
    bloodGroup: row.bloodGroup,
    city: row.city,
  };
}

/** The signed-in person's own donor record, as far as the circle needs it. */
async function ownRecord(userId: string) {
  const donor = await prisma.donor.findUnique({ where: { userId } });
  if (!donor) return null;
  return {
    id: donor.id,
    bloodGroup: donor.bloodGroup,
    city: donor.city,
    eligibility: eligibility(decrypt(donor.dateOfBirthEnc, 'donor.dateOfBirth'), donor.lastDonationAt),
  };
}

familyRouter.get('/', handle(async (req, res) => {
  const [rows, me] = await Promise.all([
    prisma.familyMember.findMany({ where: { ownerId: req.user!.id }, orderBy: { createdAt: 'asc' } }),
    ownRecord(req.user!.id),
  ]);
  res.set('Cache-Control', 'no-store');
  res.json({ me: me && { bloodGroup: me.bloodGroup, city: me.city, eligibility: me.eligibility }, members: rows.map(memberView), limit: MAX_FAMILY_MEMBERS, relations: FAMILY_RELATIONS, cities: KNOWN_CITIES });
}));

const memberSchema = z.object({
  name: z
    .string({ message: 'Enter a name' })
    .trim()
    .min(1, 'Enter a name, or what you call this person')
    .max(40, 'Keep the name under 40 characters')
    // A notebook of names invites people to add "just in case" details. This is not the place.
    .refine((value) => !/\d{5,}/.test(value), 'Enter a name only. Do not put a CNIC or a phone number here'),
  relation: z.enum(FAMILY_RELATIONS, { message: 'Choose how you know this person' }),
  bloodGroup: bloodGroupField.nullish(),
  city: z
    .string()
    .trim()
    .max(60)
    .nullish()
    .transform((value) => (value ? knownCity(value) ?? '' : null))
    .refine((value) => value !== '', 'Choose a city from the list'),
});

// Signed-in only, so not open to the internet. The limit keeps a script from filling the table.
const writeLimiter = limiter(40, 15, 'Too many changes in a short time. Try again in a few minutes');

familyRouter.post('/', writeLimiter, handle(async (req, res) => {
  const parsed = memberSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Invalid details') });
    return;
  }
  const { name, relation, bloodGroup, city } = parsed.data;
  if ((await prisma.familyMember.count({ where: { ownerId: req.user!.id } })) >= MAX_FAMILY_MEMBERS) {
    res.status(409).json({ error: `A circle holds up to ${MAX_FAMILY_MEMBERS} people. Remove someone to add another` });
    return;
  }
  const created = await prisma.familyMember.create({
    data: { ownerId: req.user!.id, nameEnc: encrypt(name, NAME_LABEL), relation, bloodGroup: bloodGroup ?? null, city: city ?? null },
  });
  // The log says that a row was added, never who is in it.
  await audit(req, 'CREATE', 'FamilyMember', created.id);
  res.status(201).json(memberView(created));
}));

familyRouter.put('/:id', writeLimiter, handle(async (req, res) => {
  const parsed = memberSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Invalid details') });
    return;
  }
  const { name, relation, bloodGroup, city } = parsed.data;
  // The owner is part of the condition, so another person's row is simply not there.
  const changed = await prisma.familyMember.updateMany({
    where: { id: req.params.id, ownerId: req.user!.id },
    data: { nameEnc: encrypt(name, NAME_LABEL), relation, bloodGroup: bloodGroup ?? null, city: city ?? null },
  });
  if (changed.count !== 1) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  await audit(req, 'UPDATE', 'FamilyMember', req.params.id);
  res.json(memberView(await prisma.familyMember.findUniqueOrThrow({ where: { id: req.params.id } })));
}));

familyRouter.delete('/:id', writeLimiter, handle(async (req, res) => {
  const removed = await prisma.familyMember.deleteMany({ where: { id: req.params.id, ownerId: req.user!.id } });
  if (removed.count !== 1) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  await audit(req, 'DELETE', 'FamilyMember', req.params.id);
  res.status(204).end();
}));

/**
 * How many people, said without pointing at anyone: nobody, "fewer than
 * 5", or a number rounded down to the nearest five.
 */
function band(count: number): { band: 'NONE' | 'FEW' | 'ABOUT'; atLeast: number } {
  if (count === 0) return { band: 'NONE', atLeast: 0 };
  if (count < SMALL_COUNT) return { band: 'FEW', atLeast: 1 };
  return { band: 'ABOUT', atLeast: Math.floor(count / SMALL_COUNT) * SMALL_COUNT };
}

// "Find blood for this person": who in my circle could give, what the blood
// bank has, and roughly how many registered donors nearby match.
familyRouter.get('/:id/match', handle(async (req, res) => {
  const row = await prisma.familyMember.findFirst({ where: { id: req.params.id, ownerId: req.user!.id } });
  if (!row) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  if (!row.bloodGroup) {
    res.status(422).json({ error: 'Add this person’s blood group first. A match cannot be found without it' });
    return;
  }
  const patientGroup = row.bloodGroup as BloodGroup;
  const groups = supplyOrder(patientGroup);
  const [others, me, stock] = await Promise.all([
    prisma.familyMember.findMany({ where: { ownerId: req.user!.id, id: { not: row.id } }, orderBy: { createdAt: 'asc' } }),
    ownRecord(req.user!.id),
    stockByGroup(),
  ]);
  const city = row.city ?? me?.city ?? null;

  const givers = [
    ...(me?.bloodGroup && canGiveTo(me.bloodGroup as BloodGroup, patientGroup)
      ? [{ id: 'me', name: 'You', relation: 'SELF', bloodGroup: me.bloodGroup, ableToGiveNow: me.eligibility.eligible, note: me.eligibility.reason }]
      : []),
    ...others
      .filter((other) => other.bloodGroup && canGiveTo(other.bloodGroup as BloodGroup, patientGroup))
      // Whether a relative may give today is not ours to know: only their group is on record.
      .map((other) => ({ id: other.id, name: decrypt(other.nameEnc, NAME_LABEL), relation: other.relation, bloodGroup: other.bloodGroup!, ableToGiveNow: null, note: null })),
  ].sort((x, y) => groups.indexOf(x.bloodGroup as BloodGroup) - groups.indexOf(y.bloodGroup as BloodGroup));

  // Registered donors nearby who could give today, as a rough number only.
  // The person asking is left out: they are already named in the circle above.
  const donors = city
    ? await findDonors(prisma, { patientGroup, city, consent: 'ALERTS', ableToGiveOn: bankToday(), excludeDonorIds: me ? [me.id] : [] })
    : [];

  res.set('Cache-Control', 'no-store');
  res.json({
    member: memberView(row),
    // The groups this person can be given, their own first.
    groups,
    circle: givers,
    unknownGroups: others.filter((other) => !other.bloodGroup).length + (me && !me.bloodGroup ? 1 : 0),
    // Levels only ("enough", "running low", "none"), not bag counts.
    bank: groups.map((bloodGroup) => ({ bloodGroup, level: stock.find((entry) => entry.bloodGroup === bloodGroup)!.level })),
    donorsNearby: city ? { city, nearby: citiesNear(city).slice(1).map((entry) => entry.city), ...band(donors.length) } : null,
  });
}));
