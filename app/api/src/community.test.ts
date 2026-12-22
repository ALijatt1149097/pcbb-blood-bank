// Tests for invites, the university leaderboard and the "reached a hospital"
// updates: what each rule allows, and above all what these features do NOT
// give away about a person. They need a throwaway PostgreSQL database in
// DATABASE_URL.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';

const { createApp } = await import('./app.js');
const { prisma } = await import('./lib/prisma.js');
const { invitePointsFor, newInviteCode, readInviteCode } = await import('./lib/community.js');
const rules = await import('./lib/communityRules.js');
const { CAMPUSES } = await import('./lib/campuses.js');
const { addDays, bankToday, dayString } = await import('./lib/dates.js');
const { forgetLeaderboards, periodStart } = await import('./lib/leaderboard.js');
const { emptyCommunity, emptyDatabase, emptySupply } = await import('./test-support/db.js');
const { giveBag, giveBlood, makeDonorAccount } = await import('./test-support/community.js');
const { freshAddress, makeStaff, results, sessions } = await import('./test-support/supply.js');
const app = createApp();
let signIn = sessions(app);

const DAY_MS = 24 * 3600 * 1000;
type Account = Awaited<ReturnType<typeof makeDonorAccount>>;

/** Opens the Community screen's data as the given person. */
const community = async (email: string) => (await signIn(email)).get('/api/community');
const codeOf = async (email: string): Promise<string> => (await community(email)).body.invite.code;
const accept = async (email: string, code: string) =>
  (await signIn(email)).post('/api/community/invite/accept').set('X-Forwarded-For', freshAddress()).send({ code });
const check = (code: string) => request(app).get(`/api/invites/${code}`).set('X-Forwarded-For', freshAddress());
const joinCampus = async (email: string, campusId: string | null) => (await signIn(email)).put('/api/community/campus').send({ campusId });
const board = (period?: string) => request(app).get(`/api/leaderboard${period ? `?period=${period}` : ''}`).set('X-Forwarded-For', freshAddress());

beforeAll(async () => {
  await emptyDatabase();
  await makeStaff();
});

beforeEach(async () => {
  await emptySupply();
  await emptyCommunity();
  await prisma.donor.deleteMany();
  await prisma.user.deleteMany({ where: { role: 'DONOR', email: { not: 'donor@test.local' } } });
  signIn = sessions(app);
  forgetLeaderboards();
});

afterAll(async () => {
  await emptyDatabase();
  await prisma.$disconnect();
});

describe('invite codes', () => {
  it('are random, unambiguous, and tidy up what people type', () => {
    const codes = new Set(Array.from({ length: 200 }, () => newInviteCode()));
    expect(codes.size).toBe(200);
    for (const code of codes) expect(code).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
    const code = [...codes][0]!;
    expect(readInviteCode(` ${code.slice(0, 4).toLowerCase()}-${code.slice(4)} `)).toBe(code);
    for (const bad of ['', 'SHORT', 'TOO-LONG-CODE-1', 'ABCD0123', '<script>', 42, null]) expect(readInviteCode(bad)).toBeNull();
  });

  it('gives each donor one code that stays the same', async () => {
    await makeDonorAccount('Amna');
    await makeDonorAccount('Bilal');
    const first = await codeOf('amna@test.local');
    expect(first).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
    expect(await codeOf('amna@test.local')).toBe(first);
    expect(await codeOf('bilal@test.local')).not.toBe(first);
  });

  it('tells a visitor whether a code is real, and nothing about whose it is', async () => {
    const amna = await makeDonorAccount('Amna');
    const code = await codeOf('amna@test.local');
    const res = await check(code.toLowerCase());
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ valid: true, code });
    expect(JSON.stringify(res.body)).not.toContain(amna.fullName.split(' ')[0]);
    expect((await check('ZZZZ9999')).status).toBe(404);
    expect((await check('nonsense')).status).toBe(404);
  });

  it('stops answering an address that tries many codes', async () => {
    const address = freshAddress();
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await request(app).get('/api/invites/ZZZZ9999').set('X-Forwarded-For', address)).status;
    expect(last).toBe(429);
  });
});

describe('joining through an invite', () => {
  let amna: Account;
  let code: string;

  beforeEach(async () => {
    amna = await makeDonorAccount('Amna', { accountAgeDays: 200 });
    code = await codeOf('amna@test.local');
  });

  it('links a new account to the friend who invited them', async () => {
    const bilal = await makeDonorAccount('Bilal');
    const res = await accept('bilal@test.local', code);
    expect(res.status).toBe(201);
    expect(res.body.invited).toEqual({ joinedOn: dayString(bankToday()), bonusEarned: false });
    expect(res.body.canEnterCode).toBe(false);

    const mine = (await community('amna@test.local')).body.invite;
    expect(mine).toMatchObject({ joined: 1, donated: 0, points: 0 });
    expect(mine.friends).toEqual([{ joinedOn: dayString(bankToday()), donated: false }]);
    // The inviter learns that someone joined. Not who.
    const sent = JSON.stringify(mine);
    for (const secret of [bilal.fullName, 'Bilal', bilal.email, bilal.donorId, bilal.userId]) expect(sent).not.toContain(secret);
  });

  it('gives both people points once the friend gives blood, and not before', async () => {
    const bilal = await makeDonorAccount('Bilal');
    await accept('bilal@test.local', code);
    expect(await invitePointsFor(prisma, amna.donorId)).toMatchObject({ points: 0, invitesRewarded: 0 });

    await giveBlood(bilal.donorId);
    const inviter = await invitePointsFor(prisma, amna.donorId);
    expect(inviter).toMatchObject({ points: rules.INVITE_POINTS_INVITER, invitesRewarded: 1, welcomeBonus: 0 });
    expect(inviter.history).toEqual([{ on: dayString(bankToday()), points: rules.INVITE_POINTS_INVITER, why: expect.stringMatching(/friend/) }]);
    const friend = await invitePointsFor(prisma, bilal.donorId);
    expect(friend).toMatchObject({ points: rules.INVITE_POINTS_FRIEND, invitesRewarded: 0, welcomeBonus: rules.INVITE_POINTS_FRIEND });

    expect((await community('amna@test.local')).body.invite).toMatchObject({ joined: 1, donated: 1, points: rules.INVITE_POINTS_INVITER });
    expect((await community('bilal@test.local')).body.invite.invited.bonusEarned).toBe(true);
    // A second donation by the same friend earns nothing more.
    await prisma.donation.deleteMany({ where: { donorId: bilal.donorId } });
    await giveBlood(bilal.donorId, 0);
    await prisma.donation.create({ data: { donorId: bilal.donorId, donatedAt: addDays(bankToday(), 90), volumeMl: 450, location: 'Test' } });
    expect((await invitePointsFor(prisma, amna.donorId)).points).toBe(rules.INVITE_POINTS_INVITER);
  });

  it('does not count blood the friend gave before they joined', async () => {
    const bilal = await makeDonorAccount('Bilal');
    await giveBlood(bilal.donorId, 100);
    await accept('bilal@test.local', code);
    expect((await invitePointsFor(prisma, amna.donorId)).points).toBe(0);
    expect((await invitePointsFor(prisma, bilal.donorId)).points).toBe(0);
  });

  it('adds up over several friends, and the statement matches the total', async () => {
    for (const name of ['Bilal', 'Chand', 'Dua']) {
      const friend = await makeDonorAccount(name);
      await accept(friend.email, code);
      if (name !== 'Dua') await giveBlood(friend.donorId);
    }
    const points = await invitePointsFor(prisma, amna.donorId);
    expect(points).toMatchObject({ points: 2 * rules.INVITE_POINTS_INVITER, invitesRewarded: 2 });
    expect(points.history.reduce((sum, line) => sum + line.points, 0)).toBe(points.points);
    const mine = (await community('amna@test.local')).body.invite;
    expect(mine).toMatchObject({ joined: 3, donated: 2 });
    expect(mine.friends.map((f: { donated: boolean }) => f.donated)).toEqual([true, true, false]);
  });

  it('awards the points with the donation itself, whatever the lab finds later', async () => {
    // If points waited for a clear test, missing points would tell the
    // inviter their friend's test result.
    const bilal = await makeDonorAccount('Bilal');
    await accept('bilal@test.local', code);
    const bag = await giveBag(bilal.donorId, { daysAgo: 0, status: 'QUARANTINE' });
    const lab = await signIn('lab@test.local');
    expect((await lab.post(`/api/stock/units/${bag.id}/test`).send({ bloodGroup: 'O+', results: results('HCV') })).status).toBe(200);
    expect((await prisma.bloodUnit.findUniqueOrThrow({ where: { id: bag.id } })).status).toBe('DISCARDED');
    expect((await invitePointsFor(prisma, amna.donorId)).points).toBe(rules.INVITE_POINTS_INVITER);
  });

  it('refuses your own code, a second invite, an unknown code and a malformed one', async () => {
    await makeDonorAccount('Bilal');
    await makeDonorAccount('Chand', { accountAgeDays: 200 });
    const own = await accept('amna@test.local', code);
    expect(own.status).toBe(422);
    expect(own.body.error).toMatch(/your own/);

    expect((await accept('bilal@test.local', 'ZZZZ9999')).status).toBe(404);
    expect((await accept('bilal@test.local', 'not a code')).status).toBe(400);
    expect((await accept('bilal@test.local', code)).status).toBe(201);
    const again = await accept('bilal@test.local', await codeOf('chand@test.local'));
    expect(again.status).toBe(409);
    expect(await prisma.referral.count()).toBe(1);
  });

  it('is for new accounts only', async () => {
    await makeDonorAccount('Old', { accountAgeDays: rules.INVITE_WINDOW_DAYS + 1 });
    await makeDonorAccount('Recent', { accountAgeDays: rules.INVITE_WINDOW_DAYS - 1 });
    const old = await accept('old@test.local', code);
    expect(old.status).toBe(422);
    expect(old.body.error).toMatch(/first 14 days/);
    expect((await community('old@test.local')).body.invite.canEnterCode).toBe(false);
    expect((await community('recent@test.local')).body.invite.canEnterCode).toBe(true);
    expect((await accept('recent@test.local', code)).status).toBe(201);
  });

  it('does not let two new people invite each other', async () => {
    await makeDonorAccount('Bilal');
    await makeDonorAccount('Chand');
    expect((await accept('chand@test.local', await codeOf('bilal@test.local'))).status).toBe(201);
    const back = await accept('bilal@test.local', await codeOf('chand@test.local'));
    expect(back.status).toBe(422);
    expect(back.body.error).toMatch(/joined through your invite/);
  });

  it('needs a signed-in donor', async () => {
    expect((await request(app).get('/api/community')).status).toBe(401);
    expect((await request(app).post('/api/community/invite/accept').send({ code })).status).toBe(401);
    // Staff have no donor record, and neither does a donor login without one.
    for (const email of ['bank@test.local', 'ward-a@test.local', 'admin@test.local', 'donor@test.local']) {
      expect((await community(email)).status, email).toBe(404);
      expect((await accept(email, code)).status, email).toBe(404);
    }
  });

  it('writes to the audit log that an invite was used, without saying whose', async () => {
    const bilal = await makeDonorAccount('Bilal');
    await accept('bilal@test.local', code);
    const line = await prisma.auditLog.findFirstOrThrow({ where: { action: 'INVITE_ACCEPTED' }, orderBy: { createdAt: 'desc' } });
    expect(line.userId).toBe(bilal.userId);
    expect(line.detail ?? '').not.toContain(code);
  });
});

describe('choosing a university', () => {
  it('saves the choice and offers the whole list', async () => {
    await makeDonorAccount('Amna');
    const before = (await community('amna@test.local')).body.campus;
    expect(before.current).toBeNull();
    expect(before.options).toHaveLength(CAMPUSES.length);

    const res = await joinCampus('amna@test.local', 'nust');
    expect(res.status).toBe(200);
    expect(res.body.current).toEqual({ id: 'nust', name: 'National University of Sciences and Technology', city: 'Islamabad' });
    expect(res.body.standing).toMatchObject({ listed: false, members: 1, needs: rules.LEADERBOARD_MIN_MEMBERS - 1 });
    expect((await community('amna@test.local')).body.campus.current.id).toBe('nust');
  });

  it('refuses a university that is not on the list', async () => {
    await makeDonorAccount('Amna');
    for (const campusId of ['hogwarts', '', 42, undefined]) {
      expect((await joinCampus('amna@test.local', campusId as string)).status).toBe(400);
    }
  });

  it('allows a change once every 30 days, and leaving counts as a change', async () => {
    const amna = await makeDonorAccount('Amna');
    expect((await joinCampus('amna@test.local', 'nust')).status).toBe(200);
    // Choosing the same one again is not a change.
    expect((await joinCampus('amna@test.local', 'nust')).status).toBe(200);
    const soon = await joinCampus('amna@test.local', 'lums');
    expect(soon.status).toBe(422);
    expect(soon.body.error).toMatch(/once every 30 days/);
    expect((await joinCampus('amna@test.local', null)).status).toBe(422);

    await prisma.communityProfile.update({
      where: { donorId: amna.donorId },
      data: { campusChangedAt: new Date(Date.now() - (rules.CAMPUS_CHANGE_DAYS + 1) * DAY_MS) },
    });
    expect((await joinCampus('amna@test.local', null)).status).toBe(200);
    // Leaving and joining another straight away would dodge the rule.
    expect((await joinCampus('amna@test.local', 'lums')).status).toBe(422);
  });
});

describe('the university leaderboard', () => {
  /** Puts `members` donors into a university; the first `donors` of them give `each` donations this year. */
  async function campus(campusId: string, members: number, donors = 0, each = 1) {
    for (let i = 0; i < members; i++) {
      const account = await makeDonorAccount(`${campusId.replace(/\W/g, '')}${i}`);
      await prisma.communityProfile.create({ data: { donorId: account.donorId, inviteCode: newInviteCode(), campusId, campusChangedAt: new Date() } });
      if (i < donors) {
        for (let k = 0; k < each; k++) {
          await prisma.donation.create({ data: { donorId: account.donorId, donatedAt: addDays(periodStart('year')!, k * 90), volumeMl: 450, location: 'Test' } });
        }
      }
    }
  }

  it('can be read by anyone and holds counts per university, nothing about a person', async () => {
    await campus('nust', 4, 3);
    const res = await board();
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=60');
    expect(res.body).toMatchObject({ period: 'year', from: dayString(periodStart('year')), minMembers: rules.LEADERBOARD_MIN_MEMBERS, gettingStarted: 0 });
    expect(res.body.standings).toEqual([
      { campusId: 'nust', name: 'National University of Sciences and Technology', city: 'Islamabad', rank: 1, members: 4, donors: 3, donations: 3 },
    ]);
    const sent = JSON.stringify(res.body);
    for (const secret of ['Tester', '@test.local', 'donorId', 'inviteCode']) expect(sent).not.toContain(secret);
  });

  it('lists a university only once it has three members', async () => {
    await campus('nust', 3, 1);
    await campus('lums', 2, 2);
    await campus('ku', 1, 1);
    const res = await board();
    expect(res.body.standings.map((row: { campusId: string }) => row.campusId)).toEqual(['nust']);
    // Which universities are still small is not said: only how many.
    expect(res.body.gettingStarted).toBe(2);
    expect(JSON.stringify(res.body)).not.toMatch(/lums|Lahore University|Karachi/);

    // A third member puts it on the board.
    const third = await makeDonorAccount('Third');
    expect((await joinCampus(third.email, 'lums')).body.standing).toMatchObject({ listed: true, members: 3, needs: 0 });
    expect((await board()).body.standings.map((row: { campusId: string }) => row.campusId)).toEqual(['lums', 'nust']);
  });

  it('orders by donations, then by donors, and lets equals share a place', async () => {
    await campus('nust', 3, 3, 1); // 3 donations by 3 donors
    await campus('lums', 3, 1, 3); // 3 donations by 1 donor
    await campus('ku', 4, 2, 2); // 4 donations
    await campus('qau', 3, 3, 1); // the same as nust
    await campus('pu', 3, 0); // members, no donations yet
    const rows = (await board()).body.standings.map((row: { campusId: string; rank: number; donations: number }) => [row.campusId, row.rank, row.donations]);
    expect(rows).toEqual([['ku', 1, 4], ['nust', 2, 3], ['qau', 2, 3], ['lums', 4, 3], ['pu', 5, 0]]);
  });

  it('counts this year only, or everything, as asked', async () => {
    await campus('nust', 3, 2);
    const member = await prisma.communityProfile.findFirstOrThrow({ where: { campusId: 'nust' } });
    await prisma.donation.create({ data: { donorId: member.donorId, donatedAt: addDays(periodStart('year')!, -1), volumeMl: 450, location: 'Test' } });
    expect((await board('year')).body.standings[0]).toMatchObject({ donations: 2 });
    const all = await board('all');
    expect(all.body).toMatchObject({ period: 'all', from: null });
    expect(all.body.standings[0]).toMatchObject({ donations: 3 });
    expect((await board('week')).status).toBe(400);
  });

  it('tells a member where their university stands', async () => {
    await campus('nust', 3, 3);
    await campus('lums', 3, 1);
    const member = await makeDonorAccount('Member');
    expect((await joinCampus(member.email, 'lums')).body.standing).toMatchObject({ listed: true, rank: 2, of: 2, members: 4, donations: 1 });
  });
});

describe('"your blood reached a hospital"', () => {
  /** Takes a tested bag through a hospital request, as far as `until`. Returns the request's id. */
  async function send(group: string, until: 'approved' | 'dispatched' | 'delivered', ward = 'ward-a@test.local') {
    const asked = await (await signIn(ward)).post('/api/requests').set('X-Forwarded-For', freshAddress()).send({
      patientRef: `MR-SECRET-${Date.now() % 100000}`, bloodGroup: group, unitsRequested: 1, urgency: 'URGENT', reason: 'THALASSAEMIA',
      neededBy: dayString(bankToday()), ward: 'Paediatric ward 7',
    });
    expect(asked.status).toBe(201);
    const bank = await signIn('bank@test.local');
    expect((await bank.post(`/api/requests/${asked.body.id}/approve`).send({ units: 1 })).status).toBe(200);
    if (until === 'approved') return asked.body.id as string;
    expect((await bank.post(`/api/requests/${asked.body.id}/dispatch`).send({})).status).toBe(200);
    if (until === 'dispatched') return asked.body.id as string;
    expect((await (await signIn(ward)).post(`/api/requests/${asked.body.id}/deliver`).send({})).status).toBe(200);
    return asked.body.id as string;
  }
  const impact = async (email: string) => (await community(email)).body.impact;
  const unseen = async (email: string) => (await (await signIn(email)).get('/api/community/unseen')).body.unseen;

  it('appears when the hospital confirms the blood arrived, and not a step earlier', async () => {
    const amna = await makeDonorAccount('Amna');
    const bag = await giveBag(amna.donorId, { daysAgo: 3, status: 'QUARANTINE' });
    const nothing = { donations: 1, reached: 0, unseen: 0, updates: [] };
    expect(await impact('amna@test.local')).toEqual(nothing);

    const lab = await signIn('lab@test.local');
    expect((await lab.post(`/api/stock/units/${bag.id}/test`).send({ bloodGroup: 'O+', results: results() })).status).toBe(200);
    expect(await impact('amna@test.local')).toEqual(nothing);

    const requestId = await send('O+', 'dispatched');
    expect(await impact('amna@test.local')).toEqual(nothing);
    expect(await unseen('amna@test.local')).toBe(0);

    expect((await (await signIn('ward-a@test.local')).post(`/api/requests/${requestId}/deliver`).send({})).status).toBe(200);
    expect(await impact('amna@test.local')).toEqual({
      donations: 1, reached: 1, unseen: 1,
      updates: [{ donatedOn: dayString(addDays(bankToday(), -3)), reachedOn: dayString(bankToday()), hospital: 'Hospital A', city: 'Lahore', isNew: true }],
    });
    expect(await unseen('amna@test.local')).toBe(1);
  });

  it('is new until the donor has read it', async () => {
    const amna = await makeDonorAccount('Amna');
    await giveBag(amna.donorId);
    await send('O+', 'delivered');
    expect(await unseen('amna@test.local')).toBe(1);
    expect((await (await signIn('amna@test.local')).post('/api/community/impact/seen')).status).toBe(204);
    expect(await unseen('amna@test.local')).toBe(0);
    expect(await impact('amna@test.local')).toMatchObject({ reached: 1, unseen: 0, updates: [{ isNew: false }] });

    // A later donation that arrives is new again; the first stays read.
    await giveBag(amna.donorId, { daysAgo: 0 });
    await send('O+', 'delivered', 'ward-b@test.local');
    const now = await impact('amna@test.local');
    expect(now).toMatchObject({ donations: 2, reached: 2, unseen: 1 });
    expect(now.updates.map((u: { hospital: string; isNew: boolean }) => [u.hospital, u.isNew])).toEqual([['Hospital B', true], ['Hospital A', false]]);
    expect(await unseen('amna@test.local')).toBe(1);
  });

  it('says nothing about the patient, the ward, the request or the bag', async () => {
    const amna = await makeDonorAccount('Amna');
    const bag = await giveBag(amna.donorId);
    const requestId = await send('O+', 'delivered');
    const sent = JSON.stringify((await community('amna@test.local')).body);
    const row = await prisma.bloodRequest.findUniqueOrThrow({ where: { id: requestId } });
    for (const secret of [row.patientRef, 'MR-SECRET', 'Paediatric', 'THALASSAEMIA', 'URGENT', requestId, 'REQ-', bag.id, bag.bagNumber, 'ward-a']) {
      expect(sent, secret).not.toContain(secret);
    }
    expect(Object.keys((await impact('amna@test.local')).updates[0]).sort()).toEqual(['city', 'donatedOn', 'hospital', 'isNew', 'reachedOn']);
  });

  it('shows the same "nothing yet" for a bag in stock, a damaged bag and a bag that failed a test', async () => {
    // What the donor is sent must not let them work out a test result.
    const inStock = await makeDonorAccount('Instock');
    const failed = await makeDonorAccount('Failed');
    const damaged = await makeDonorAccount('Damaged');
    await giveBag(inStock.donorId);
    const reactive = await giveBag(failed.donorId, { status: 'QUARANTINE' });
    const leaking = await giveBag(damaged.donorId);
    expect((await (await signIn('lab@test.local')).post(`/api/stock/units/${reactive.id}/test`).send({ bloodGroup: 'O+', results: results('HIV') })).status).toBe(200);
    expect((await (await signIn('bank@test.local')).post(`/api/stock/units/${leaking.id}/discard`).send({ reason: 'DAMAGED', note: 'Leaking' })).status).toBe(200);

    const answers = await Promise.all(['instock', 'failed', 'damaged'].map((name) => impact(`${name}@test.local`)));
    for (const answer of answers) expect(answer).toEqual({ donations: 1, reached: 0, unseen: 0, updates: [] });
  });

  it('shows a donor their own updates only', async () => {
    const amna = await makeDonorAccount('Amna');
    await makeDonorAccount('Bilal');
    await giveBag(amna.donorId);
    await send('O+', 'delivered');
    expect(await impact('bilal@test.local')).toEqual({ donations: 0, reached: 0, unseen: 0, updates: [] });
    expect(await unseen('bilal@test.local')).toBe(0);
    // Accounts without a donor record have nothing to count.
    expect(await unseen('bank@test.local')).toBe(0);
    expect((await request(app).get('/api/community/unseen')).status).toBe(401);
  });
});
