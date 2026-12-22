// Community: what brings new donors in and keeps the ones who came.
//
//   /api/community    a signed-in donor's own invites, university and
//                     "reached a hospital" updates
//   /api/invites      anyone: "is this invite code real?"
//   /api/leaderboard  anyone: the university leaderboard
//
// The two open routes give out no personal data at all. An invite code
// answers yes or no, never whose it is. The leaderboard is counts per
// university, and only for universities with a few members.
import { Router, type Request } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { audit } from '../lib/audit.js';
import { CAMPUSES, campusById } from '../lib/campuses.js';
import { acceptInvite, inviteView, profileOf, readInviteCode } from '../lib/community.js';
import { CAMPUS_CHANGE_DAYS } from '../lib/communityRules.js';
import { addDays } from '../lib/dates.js';
import { handle, limiter, Refusal } from '../lib/http.js';
import { impactFor, unseenImpact } from '../lib/impact.js';
import { forgetLeaderboards, leaderboard, LEADERBOARD_SECONDS, PERIODS, standingOf } from '../lib/leaderboard.js';
import { requireAuth } from '../middleware/auth.js';

// ------------------------------------------------------------ Signed-in donor

export const communityRouter = Router();
communityRouter.use(requireAuth);

/**
 * The donor record behind the signed-in account. Staff accounts have none,
 * and these screens are not for them.
 */
async function ownDonor(req: Request) {
  const donor = await prisma.donor.findUnique({
    where: { userId: req.user!.id },
    select: { id: true, user: { select: { createdAt: true } } },
  });
  if (!donor) throw new Refusal(404, 'This account has no donor record');
  return donor;
}

/** When the donor may next change university, or null if they may now. */
function nextCampusChange(profile: { campusChangedAt: Date | null }): Date | null {
  if (!profile.campusChangedAt) return null;
  const next = addDays(profile.campusChangedAt, CAMPUS_CHANGE_DAYS);
  return next > new Date() ? next : null;
}

async function campusView(profile: { campusId: string | null; campusChangedAt: Date | null }) {
  const campus = campusById(profile.campusId);
  return {
    current: campus,
    standing: campus ? await standingOf(prisma, campus.id) : null,
    changeFrom: nextCampusChange(profile),
    changeDays: CAMPUS_CHANGE_DAYS,
    options: CAMPUSES,
  };
}

// Everything the Community screen shows, in one answer.
communityRouter.get('/', handle(async (req, res) => {
  const donor = await ownDonor(req);
  const profile = await profileOf(prisma, donor.id);
  const [invite, campus, impact] = await Promise.all([
    inviteView(prisma, donor, profile.inviteCode),
    campusView(profile),
    impactFor(prisma, donor.id, profile.impactSeenAt),
  ]);
  res.set('Cache-Control', 'no-store');
  res.json({ invite, campus, impact });
}));

// The number beside "Community" in the menu. Asked on every screen, so it is one small count.
communityRouter.get('/unseen', handle(async (req, res) => {
  const donor = await prisma.donor.findUnique({
    where: { userId: req.user!.id },
    select: { id: true, community: { select: { impactSeenAt: true } } },
  });
  res.set('Cache-Control', 'no-store');
  res.json({ unseen: donor ? await unseenImpact(prisma, donor.id, donor.community?.impactSeenAt ?? null) : 0 });
}));

// The donor has read their updates: from now on only later ones are new.
communityRouter.post('/impact/seen', handle(async (req, res) => {
  const donor = await ownDonor(req);
  const profile = await profileOf(prisma, donor.id);
  await prisma.communityProfile.update({ where: { id: profile.id }, data: { impactSeenAt: new Date() } });
  res.status(204).end();
}));

// Guessing codes is hopeless (see communityRules.ts). The limit keeps it that way.
const acceptLimiter = limiter(10, 15, 'Too many attempts. Try again in a few minutes');

communityRouter.post('/invite/accept', acceptLimiter, handle(async (req, res) => {
  const code = readInviteCode((req.body as { code?: unknown } | undefined)?.code);
  if (!code) {
    res.status(400).json({ error: 'An invite code is 8 letters and digits, for example K7QM2XPD' });
    return;
  }
  const donor = await ownDonor(req);
  const referral = await acceptInvite(prisma, donor, code);
  // The log says that an invite was used, not whose.
  await audit(req, 'INVITE_ACCEPTED', 'Referral', referral.id);
  const profile = await profileOf(prisma, donor.id);
  res.status(201).json(await inviteView(prisma, donor, profile.inviteCode));
}));

const campusSchema = z.object({ campusId: z.string().max(20).nullable() });

communityRouter.put('/campus', handle(async (req, res) => {
  const parsed = campusSchema.safeParse(req.body);
  if (!parsed.success || (parsed.data.campusId !== null && !campusById(parsed.data.campusId))) {
    res.status(400).json({ error: 'Choose a university from the list' });
    return;
  }
  const { campusId } = parsed.data;
  const donor = await ownDonor(req);
  const profile = await profileOf(prisma, donor.id);
  if (profile.campusId === campusId) {
    res.json(await campusView(profile));
    return;
  }
  const wait = nextCampusChange(profile);
  if (wait) {
    throw new Refusal(422, `You can change your university once every ${CAMPUS_CHANGE_DAYS} days. You can change it again on ${wait.toISOString().slice(0, 10)}`);
  }
  const updated = await prisma.communityProfile.update({
    where: { id: profile.id },
    data: { campusId, campusChangedAt: new Date() },
  });
  forgetLeaderboards();
  await audit(req, 'CAMPUS_CHANGED', 'CommunityProfile', profile.id, campusId ?? 'left');
  res.json(await campusView(updated));
}));

// ------------------------------------------------------------- Open: invites

export const invitesRouter = Router();

// One address may check a handful of codes, which is all an honest visitor needs.
const checkLimiter = limiter(30, 15, 'Too many attempts. Try again in a few minutes');

// Says whether a code is real, so the invite page can greet the visitor or
// tell them the link is broken. It never says whose code it is.
invitesRouter.get('/:code', checkLimiter, handle(async (req, res) => {
  const code = readInviteCode(req.params.code);
  const known = code ? await prisma.communityProfile.findUnique({ where: { inviteCode: code }, select: { id: true } }) : null;
  res.set('Cache-Control', 'no-store');
  if (!known) {
    res.status(404).json({ error: 'This invite link is not valid' });
    return;
  }
  res.json({ valid: true, code });
}));

// --------------------------------------------------------- Open: leaderboard

export const leaderboardRouter = Router();

const boardLimiter = limiter(120, 1, 'Too many requests. Try again in a minute');
const boardSchema = z.object({ period: z.enum(PERIODS).default('year') });

leaderboardRouter.get('/', boardLimiter, handle(async (req, res) => {
  const parsed = boardSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Choose this year or all time' });
    return;
  }
  res.set('Cache-Control', `public, max-age=${LEADERBOARD_SECONDS}`);
  res.json(await leaderboard(parsed.data.period));
}));
