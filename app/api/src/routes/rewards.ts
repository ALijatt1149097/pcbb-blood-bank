// A donor's own level, points and badges. How they are worked out is in
// lib/rewards.ts. A donor sees their own and nobody else's: there is no
// ranking of donors.
import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { settleVisits } from '../lib/appointments.js';
import { handle } from '../lib/http.js';
import { LEVELS, POINTS, rewardsFor } from '../lib/rewards.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const rewardsRouter = Router();
rewardsRouter.use(requireAuth);

rewardsRouter.get('/', requireRole('DONOR'), handle(async (req, res) => {
  const donor = await prisma.donor.findUnique({ where: { userId: req.user!.id }, select: { id: true, fullName: true, bloodGroup: true } });
  if (!donor) {
    res.status(404).json({ error: 'There is no donor record linked to this account yet' });
    return;
  }
  // A donation recorded today may have completed a booked visit.
  await settleVisits();
  const rewards = await rewardsFor(donor.id);
  res.json({
    holder: { fullName: donor.fullName, bloodGroup: donor.bloodGroup },
    ...rewards,
    // The ladder and the price list, so the screen can explain itself.
    levels: LEVELS,
    pointRules: { donation: POINTS.DONATION, keptVisit: POINTS.KEPT_VISIT, invitedFriend: POINTS.INVITED_FRIEND, joinedByInvite: POINTS.JOINED_BY_INVITE },
  });
}));
