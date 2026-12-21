// Donor registry: search, view, register, and the CNIC check.
import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { audit } from '../lib/audit.js';
import { CNIC_PATTERN, lookupCitizen } from '../lib/nadra.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const donorsRouter = Router();
donorsRouter.use(requireAuth);

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;

// Who may read donor records, and who may add them.
const canRead = requireRole('SUPER_ADMIN', 'BANK_STAFF', 'LAB_TECH', 'AUDITOR');
const canWrite = requireRole('SUPER_ADMIN', 'BANK_STAFF');

const listSchema = z.object({
  search: z.string().trim().max(100).optional(),
  bloodGroup: z.enum(BLOOD_GROUPS).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

donorsRouter.get('/', canRead, async (req, res) => {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid search options' });
    return;
  }
  const { search, bloodGroup, page, pageSize } = parsed.data;

  // Prisma builds a parameterized query from this object, so whatever the
  // user types in the search box is always treated as data, never as SQL.
  const where: Prisma.DonorWhereInput = {
    ...(bloodGroup ? { bloodGroup } : {}),
    ...(search
      ? {
          OR: [
            { fullName: { contains: search, mode: 'insensitive' } },
            { cnic: { contains: search } },
            { city: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [total, items] = await Promise.all([
    prisma.donor.count({ where }),
    prisma.donor.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  res.json({ total, page, pageSize, items });
});

donorsRouter.get('/stats', canRead, async (_req, res) => {
  const groups = await prisma.donor.groupBy({ by: ['bloodGroup'], _count: { _all: true } });
  const counts = Object.fromEntries(BLOOD_GROUPS.map((g) => [g, 0]));
  for (const g of groups) counts[g.bloodGroup] = g._count._all;
  res.json({ total: groups.reduce((sum, g) => sum + g._count._all, 0), byBloodGroup: counts });
});

// Looks a CNIC up in the ID service so the form can fill itself in.
donorsRouter.get('/verify-cnic/:cnic', canWrite, async (req, res) => {
  const { cnic } = req.params;
  if (!CNIC_PATTERN.test(cnic)) {
    res.status(400).json({ error: 'CNIC must look like 12345-1234567-1' });
    return;
  }
  const existing = await prisma.donor.findUnique({ where: { cnic }, select: { id: true } });
  if (existing) {
    res.status(409).json({ error: 'A donor with this CNIC is already registered', donorId: existing.id });
    return;
  }
  try {
    const citizen = await lookupCitizen(cnic);
    await audit(req, 'CNIC_LOOKUP', 'Citizen', undefined, citizen ? 'found' : 'not found');
    if (!citizen) {
      res.status(404).json({ error: 'The ID service has no record of this CNIC' });
      return;
    }
    res.json(citizen);
  } catch {
    res.status(502).json({ error: 'The ID service is not answering. Try again shortly' });
  }
});

donorsRouter.get('/:id', canRead, async (req, res) => {
  const donor = await prisma.donor.findUnique({ where: { id: req.params.id } });
  if (!donor) {
    res.status(404).json({ error: 'Donor not found' });
    return;
  }
  await audit(req, 'VIEW', 'Donor', donor.id);
  res.json(donor);
});

const createSchema = z.object({
  cnic: z.string().regex(CNIC_PATTERN, 'CNIC must look like 12345-1234567-1'),
  bloodGroup: z.enum(BLOOD_GROUPS),
  phone: z.string().regex(/^03\d{2}-?\d{7}$/, 'Phone must look like 0300-1234567'),
});

donorsRouter.post('/', canWrite, async (req, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid donor details' });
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

  const ageYears = (Date.now() - Date.parse(citizen.dateOfBirth)) / (365.25 * 24 * 3600 * 1000);
  if (ageYears < 18 || ageYears > 65) {
    res.status(422).json({ error: 'Donors must be between 18 and 65 years old' });
    return;
  }

  try {
    const donor = await prisma.donor.create({
      data: {
        cnic,
        bloodGroup,
        phone,
        fullName: citizen.fullName,
        fatherName: citizen.fatherName,
        gender: citizen.gender,
        dateOfBirth: new Date(citizen.dateOfBirth),
        city: citizen.city,
        address: citizen.address,
        nadraVerified: true,
        createdById: req.user!.id,
      },
    });
    await audit(req, 'CREATE', 'Donor', donor.id);
    res.status(201).json(donor);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      res.status(409).json({ error: 'A donor with this CNIC is already registered' });
      return;
    }
    throw error;
  }
});
