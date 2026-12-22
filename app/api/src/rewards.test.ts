// Tests for donor levels, points and badges: the arithmetic, and that a
// donor sees their own rewards and nobody else's. The first part needs no
// database at all. The second needs a throwaway PostgreSQL database in
// DATABASE_URL.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.mock('./lib/nadra.js', async (original) => {
  const { withFakeNadra } = await import('./test-support/fakeNadra.js');
  return withFakeNadra(await original<typeof import('./lib/nadra.js')>());
});

const { createApp } = await import('./app.js');
const { prisma } = await import('./lib/prisma.js');
const { dayString, bankToday } = await import('./lib/dates.js');
const { LEVELS, levelFor, POINTS, rewardsFor, rewardsFrom } = await import('./lib/rewards.js');
const { emptyDatabase, emptySupply } = await import('./test-support/db.js');
const { people } = await import('./test-support/fakeNadra.js');
const { makeStaff, sessions } = await import('./test-support/supply.js');
const { giveBlood, makeDonorAccount, makeVisit } = await import('./test-support/visits.js');
const app = createApp();
const signIn = sessions(app);

type Facts = Parameters<typeof rewardsFrom>[0];
/** Donations on the given days. "+" after a day means it was a booked visit, "#" that the card was scanned too. */
const facts = (days: string[], bloodGroup: string | null = 'O+'): Facts => ({
  bloodGroup,
  donations: days.map((text) => ({ donatedAt: new Date(`${text.slice(0, 10)}T00:00:00Z`), booked: /[+#]$/.test(text), byCard: text.endsWith('#') })),
});
const badge = (rewards: ReturnType<typeof rewardsFrom>, id: string) => rewards.badges.find((b) => b.id === id);

describe('points and levels', () => {
  it('starts a person who has not given yet as a new donor, one donation from bronze', () => {
    const rewards = rewardsFrom(facts([]));
    expect(rewards).toMatchObject({ points: 0, donations: 0, level: { id: 'NEW', name: 'New donor', reachedOn: null }, next: { id: 'BRONZE', pointsToGo: 100 }, history: [] });
    expect(rewards.badges.every((b) => !b.earned && b.earnedOn === null)).toBe(true);
  });

  it('gives 100 points for a donation and 20 more when the visit was booked', () => {
    expect(POINTS).toMatchObject({ DONATION: 100, KEPT_VISIT: 20 });
    expect(rewardsFrom(facts(['2026-01-10'])).points).toBe(100);
    expect(rewardsFrom(facts(['2026-01-10+'])).points).toBe(120);
    expect(rewardsFrom(facts(['2025-01-10', '2025-06-10+', '2026-01-10#'])).points).toBe(340);
  });

  it('moves up a level at 100, 300, 600, 1200 and 2500 points', () => {
    expect(LEVELS.map((l) => l.points)).toEqual([0, 100, 300, 600, 1200, 2500]);
    const cases: [number, string][] = [[0, 'NEW'], [99, 'NEW'], [100, 'BRONZE'], [299, 'BRONZE'], [300, 'SILVER'], [600, 'GOLD'], [1199, 'GOLD'], [1200, 'PLATINUM'], [2500, 'DIAMOND'], [99999, 'DIAMOND']];
    for (const [points, id] of cases) expect(levelFor(points).id, String(points)).toBe(id);
  });

  it('remembers the day each level was reached, and how far the next one is', () => {
    const rewards = rewardsFrom(facts(['2025-01-10', '2025-06-10', '2026-01-10']));
    expect(rewards.level).toEqual({ id: 'SILVER', name: 'Silver donor', points: 300, reachedOn: '2026-01-10' });
    expect(rewards.next).toEqual({ id: 'GOLD', name: 'Gold donor', points: 600, pointsToGo: 300 });
    // Booked visits get there one donation sooner.
    expect(rewardsFrom(facts(['2025-01-10+', '2025-06-10+', '2026-01-10+', '2026-06-10+', '2026-11-10+'])).level.id).toBe('GOLD');
  });

  it('has nothing above the top level', () => {
    const many = Array.from({ length: 30 }, (_, n) => `${1996 + n}-03-01`);
    expect(rewardsFrom(facts(many))).toMatchObject({ points: 3000, level: { id: 'DIAMOND' }, next: null });
  });

  it('lists the points like a statement, newest first, adding up to the total', () => {
    const rewards = rewardsFrom(facts(['2025-01-10', '2025-06-10+']));
    expect(rewards.history).toEqual([
      { on: '2025-06-10', points: 120, why: 'Donation at a booked visit' },
      { on: '2025-01-10', points: 100, why: 'Donation' },
    ]);
    expect(rewards.history.reduce((sum, line) => sum + line.points, 0)).toBe(rewards.points);
  });
});

describe('badges', () => {
  it('marks the first, third, fifth and tenth donation, each on its own day', () => {
    const days = ['2024-01-05', '2024-05-05', '2024-09-05', '2025-01-05', '2025-05-05'];
    const rewards = rewardsFrom(facts(days));
    expect(badge(rewards, 'FIRST_DONATION')).toMatchObject({ earned: true, earnedOn: '2024-01-05' });
    expect(badge(rewards, 'THREE_DONATIONS')).toMatchObject({ earned: true, earnedOn: '2024-09-05' });
    expect(badge(rewards, 'FIVE_DONATIONS')).toMatchObject({ earned: true, earnedOn: '2025-05-05' });
    // Not yet earned: shows how far along the donor is.
    expect(badge(rewards, 'TEN_DONATIONS')).toEqual({
      id: 'TEN_DONATIONS', name: 'Ten donations', how: 'Give blood ten times.', earned: false, earnedOn: null, have: 5, need: 10,
    });
  });

  it('gives "On time" for a kept booking and "Card carrier" for a check-in by card', () => {
    const walkIn = rewardsFrom(facts(['2026-01-10']));
    expect(badge(walkIn, 'KEPT_VISIT')?.earned).toBe(false);
    expect(badge(walkIn, 'CARD_CHECK_IN')?.earned).toBe(false);
    const booked = rewardsFrom(facts(['2025-06-10', '2026-01-10+']));
    expect(badge(booked, 'KEPT_VISIT')).toMatchObject({ earned: true, earnedOn: '2026-01-10' });
    expect(badge(booked, 'CARD_CHECK_IN')?.earned).toBe(false);
    expect(badge(rewardsFrom(facts(['2026-01-10#'])), 'CARD_CHECK_IN')).toMatchObject({ earned: true, earnedOn: '2026-01-10' });
  });

  it('gives "Year-round donor" for three donations inside twelve months, not for three spread over years', () => {
    const spread = rewardsFrom(facts(['2023-01-10', '2024-06-10', '2026-01-10']));
    expect(badge(spread, 'YEAR_ROUND')).toMatchObject({ earned: false, have: 1 });
    const close = rewardsFrom(facts(['2023-01-10', '2025-03-01', '2025-07-01', '2025-11-01']));
    expect(badge(close, 'YEAR_ROUND')).toMatchObject({ earned: true, earnedOn: '2025-11-01', have: 3 });
  });

  it('offers the rare blood group badge only to donors it can apply to', () => {
    expect(badge(rewardsFrom(facts(['2026-01-10'], 'O+')), 'RARE_GROUP')).toBeUndefined();
    expect(badge(rewardsFrom(facts([], null)), 'RARE_GROUP')).toBeUndefined();
    expect(badge(rewardsFrom(facts([], 'AB-')), 'RARE_GROUP')).toMatchObject({ earned: false });
    expect(badge(rewardsFrom(facts(['2026-01-10'], 'O-')), 'RARE_GROUP')).toMatchObject({ earned: true, earnedOn: '2026-01-10' });
  });
});

describe('a donor looks at their rewards', () => {
  let sana: Awaited<ReturnType<typeof makeDonorAccount>>;
  let bilal: Awaited<ReturnType<typeof makeDonorAccount>>;

  beforeAll(async () => {
    await emptyDatabase();
    await makeStaff();
    sana = await makeDonorAccount(people.sana, { group: 'A-' });
    bilal = await makeDonorAccount(people.bilal, { group: 'B+' });
  });
  beforeEach(async () => {
    await emptySupply();
    await prisma.donor.updateMany({ data: { lastDonationAt: null } });
  });
  afterAll(async () => {
    await emptyDatabase();
    await prisma.$disconnect();
  });

  it('adds up their own donations and nobody else\'s', async () => {
    await giveBlood(sana.donor.id, 300);
    await giveBlood(sana.donor.id, 150);
    await giveBlood(bilal.donor.id, 100);
    const res = await (await signIn(sana.email)).get('/api/rewards');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      holder: { fullName: 'Sana Tester', bloodGroup: 'A-' }, points: 200, donations: 2, level: { id: 'BRONZE' }, next: { id: 'SILVER', pointsToGo: 100 },
      pointRules: { donation: 100, keptVisit: 20 },
    });
    expect(res.body.levels).toHaveLength(6);
    expect(res.body.badges.map((b: { id: string }) => b.id)).toContain('RARE_GROUP');
    expect(JSON.stringify(res.body)).not.toContain('Bilal');
    expect((await (await signIn(bilal.email)).get('/api/rewards')).body.points).toBe(100);
  });

  it('counts a booked visit once the donation is on record, with the card bonus badge when the card was scanned', async () => {
    const bank = await signIn('bank@test.local');
    const code = (await (await signIn(sana.email)).get('/api/card')).body.code;
    const visit = await makeVisit(sana.donor.id);
    await bank.post(`/api/appointments/${visit.id}/arrive`).send({ code });
    // Checked in, but nothing given yet: no points for turning up alone.
    expect((await (await signIn(sana.email)).get('/api/rewards')).body.points).toBe(0);

    const today = dayString(bankToday())!;
    await bank.post(`/api/donors/${sana.donor.id}/donations`).send({ donatedAt: today, volumeMl: 450, hemoglobin: 13.5, location: 'PCBB Lahore Centre' });
    const res = await (await signIn(sana.email)).get('/api/rewards');
    expect(res.body.points).toBe(120);
    expect(res.body.history).toEqual([{ on: today, points: 120, why: 'Donation at a booked visit' }]);
    const earned = res.body.badges.filter((b: { earned: boolean }) => b.earned).map((b: { id: string }) => b.id);
    expect(earned.sort()).toEqual(['CARD_CHECK_IN', 'FIRST_DONATION', 'KEPT_VISIT', 'RARE_GROUP']);
  });

  it('gives no points for a visit that was booked and missed', async () => {
    await makeVisit(sana.donor.id, { daysFromNow: -3 });
    const res = await (await signIn(sana.email)).get('/api/rewards');
    expect(res.body).toMatchObject({ points: 0, donations: 0 });
  });

  it('is for donors only, and has no list of other people', async () => {
    expect((await request(app).get('/api/rewards')).status).toBe(401);
    for (const email of ['bank@test.local', 'admin@test.local', 'auditor@test.local', 'ward-a@test.local']) {
      expect((await (await signIn(email)).get('/api/rewards')).status, email).toBe(403);
    }
    expect((await (await signIn('donor@test.local')).get('/api/rewards')).status).toBe(404);
    const donor = await signIn(sana.email);
    for (const path of ['/api/rewards/all', '/api/rewards/top', `/api/rewards/${bilal.donor.id}`]) {
      expect((await donor.get(path)).status, path).toBe(404);
    }
  });

  it('counts invite points towards the level, in date order', () => {
    const invited = { on: '2026-02-01', points: 50, why: 'A friend you invited gave blood' };
    const rewards = rewardsFrom({ ...facts(['2026-01-10', '2026-06-10']), extras: [invited, { ...invited, on: '2026-03-01' }] });
    expect(rewards.points).toBe(300);
    expect(rewards.donations).toBe(2);
    // 100 + 50 + 50 + 100: Silver (300) is reached with the second donation, not before.
    expect(rewards.level).toMatchObject({ id: 'SILVER', reachedOn: '2026-06-10' });
    expect(rewards.history.map((line) => line.points)).toEqual([100, 50, 50, 100]);
  });

  it('gives a donor the points for a friend they invited who gave blood', async () => {
    await giveBlood(sana.donor.id, 200);
    await prisma.referral.create({ data: { inviterId: sana.donor.id, inviteeId: bilal.donor.id, createdAt: new Date(Date.now() - 100 * 86400000) } });
    await giveBlood(bilal.donor.id, 30);
    expect((await rewardsFor(sana.donor.id))?.points).toBe(150);
    // Bilal joined through the invite: 100 for the donation and 50 as a welcome.
    expect((await rewardsFor(bilal.donor.id))?.points).toBe(150);
    const shown = (await (await signIn(sana.email)).get('/api/rewards')).body;
    expect(shown).toMatchObject({ points: 150, pointRules: { invitedFriend: 50, joinedByInvite: 50 } });
    await prisma.referral.deleteMany();
  });

  it('answers "no such donor" for other code that asks about someone unknown', async () => {
    expect(await rewardsFor('nobody')).toBeNull();
    await giveBlood(bilal.donor.id, 40);
    expect((await rewardsFor(bilal.donor.id))?.points).toBe(100);
  });
});
