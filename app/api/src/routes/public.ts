// What anyone may read without signing in. The home page uses it to show a
// few live totals and the donation rules.
//
// The rule for this file: totals and rules only. No names, no CNICs, no
// cities, no blood group of any one person. If a figure could point at an
// individual it does not belong here.
import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { handle, limiter } from '../lib/http.js';
import { liveAppeals } from '../lib/appeals.js';
import { remember } from '../lib/remember.js';
import { DONATION_VOLUME_ML, DONOR_MAX_AGE, DONOR_MIN_AGE, MIN_DAYS_BETWEEN_DONATIONS, MIN_HEMOGLOBIN } from '../lib/rules.js';
import { publicSite, siteSettings } from '../lib/settings.js';

export const publicRouter = Router();

/** How long a counted summary is reused, by this server and by browsers. */
export const SUMMARY_SECONDS = 60;

// The same rules the server applies when staff record a donation (rules.ts),
// sent to the home page so what it tells visitors can never drift from them.
const rules = {
  minAge: DONOR_MIN_AGE,
  maxAge: DONOR_MAX_AGE,
  daysBetweenDonations: MIN_DAYS_BETWEEN_DONATIONS,
  minHemoglobin: MIN_HEMOGLOBIN,
  usualVolumeMl: DONATION_VOLUME_ML.usual,
};

/** Counts the totals. Kept for a minute: see remember.ts. */
export const publicSummary = remember(SUMMARY_SECONDS, async () => {
  const [donors, donations, hospitals, openAppeals] = await Promise.all([
    prisma.donor.count(),
    prisma.donation.count(),
    prisma.hospital.count(),
    // Public appeals for donors that are on the board right now.
    prisma.appeal.count({ where: liveAppeals() }),
  ]);
  return { donors, donations, hospitals, openAppeals, rules, countedAt: new Date().toISOString() };
});

// Anyone on the internet can call this, so one address gets a fair share and
// no more. Together with the one-minute memory above, a flood of requests
// cannot turn into a flood of database queries.
const summaryLimiter = limiter(120, 1, 'Too many requests. Try again in a minute');

publicRouter.get('/summary', summaryLimiter, handle(async (_req, res) => {
  const summary = await publicSummary();
  // Browsers and proxies may reuse the answer for as long as we do.
  res.set('Cache-Control', `public, max-age=${SUMMARY_SECONDS}`);
  res.json(summary);
}));

// What an administrator has set for the whole site: the announcement at the
// top of every page, and whether new accounts may be created. Every page
// asks for it, so the settings are kept in memory (settings.ts) and this
// costs the database nothing most of the time. Browsers must ask again each
// time, so a change by an administrator shows on the next page a visitor opens.
const siteLimiter = limiter(240, 1, 'Too many requests. Try again in a minute');

publicRouter.get('/site', siteLimiter, handle(async (_req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.json(publicSite(await siteSettings()));
}));
