// Tests for blood drives: offering to host one, the blood bank's answer,
// donors taking and giving up places, the day itself, and who is told what.
// They need a throwaway PostgreSQL database in DATABASE_URL.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';

const { createApp } = await import('./app.js');
const { prisma } = await import('./lib/prisma.js');
const { addDays, bankToday, dayString } = await import('./lib/dates.js');
const { DRIVE_MIN_DAYS_AHEAD, MAX_OPEN_PROPOSALS } = await import('./lib/drives.js');
const { publicDrives } = await import('./routes/drives.js');
const { emptyDatabase, emptySupply } = await import('./test-support/db.js');
const { makeDonorAccount, makeDrive, proposal, removeDonorAccounts } = await import('./test-support/outreach.js');
const { freshAddress, makeStaff, sessions } = await import('./test-support/supply.js');
const app = createApp();
const signIn = sessions(app);

const day = (inDays: number) => dayString(addDays(bankToday(), inDays))!;
/** Sends a proposal as `email`, from a fresh address so the hourly limit does not get in the way. */
const propose = async (email: string, body: object) => (await signIn(email)).post('/api/drives').set('X-Forwarded-For', freshAddress()).send(body);
const signUp = async (email: string, driveId: string) => (await signIn(email)).post(`/api/drives/${driveId}/signup`).set('X-Forwarded-For', freshAddress());
const publicList = async () => {
  publicDrives.forget();
  return (await request(app).get('/api/drives/public')).body as { items: Record<string, unknown>[] };
};

beforeAll(async () => {
  await emptyDatabase();
  await makeStaff();
});

beforeEach(async () => {
  await emptySupply();
  await removeDonorAccounts();
  publicDrives.forget();
});

afterAll(async () => {
  await emptyDatabase();
  await prisma.$disconnect();
});

describe('offering to host a drive', () => {
  it('needs a login', async () => {
    expect((await request(app).post('/api/drives').send(proposal())).status).toBe(401);
    expect((await request(app).get('/api/drives')).status).toBe(401);
    expect((await request(app).get('/api/drives/mine')).status).toBe(401);
  });

  it('saves the proposal, gives it to the nearest centre, and waits for the blood bank', async () => {
    const res = await propose('donor@test.local', proposal(14, { city: 'sialkot' }));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'PROPOSED', city: 'Sialkot', organisation: 'Punjab University', capacity: null, open: false });
    expect(res.body.number).toMatch(/^DRV-\d{4}-\d{4}$/);
    // Sialkot has no centre of its own. Lahore's is the closest.
    expect(res.body.centre).toMatchObject({ id: 'LHE' });
    // The host's answer never carries the phone number back.
    expect(JSON.stringify(res.body)).not.toContain('1234567');
  });

  it('names the first thing that is wrong with the form', async () => {
    const cases: [object, string][] = [
      [{ organisation: 'PU' }, 'Enter the name of the organisation, at least 3 letters'],
      [{ organisationType: 'CLUB' }, 'Choose what kind of organisation it is'],
      [{ city: 'Atlantis' }, 'Choose a city from the list'],
      [{ venue: 'Hall' }, 'Say where the drive will be held, for example "Main hall, Block B"'],
      [{ day: '2027-02-31' }, 'That day is not a real date'],
      [{ startTime: '9am' }, 'Enter the start time as hours and minutes, for example 09:00'],
      [{ startTime: '07:00' }, 'A drive runs between 08:00 and 20:00'],
      [{ startTime: '14:00', endTime: '15:00' }, 'A drive lasts at least 2 hours'],
      [{ expectedDonors: 3 }, "A drive needs at least 10 donors to be worth the team's day"],
      [{ contactPhone: '12345' }, 'Phone must look like 0300-1234567'],
    ];
    for (const [change, message] of cases) {
      const res = await propose('donor@test.local', proposal(14, change));
      expect(res.status, message).toBe(400);
      expect(res.body.error).toBe(message);
    }
    expect(await prisma.bloodDrive.count()).toBe(0);
  });

  it('asks for a week of notice from a host, and a day from the blood bank itself', async () => {
    const tooSoon = await propose('donor@test.local', proposal(DRIVE_MIN_DAYS_AHEAD - 1));
    expect(tooSoon.status).toBe(422);
    expect(tooSoon.body.error).toContain(`Choose a day from ${day(DRIVE_MIN_DAYS_AHEAD)}`);
    expect((await propose('donor@test.local', proposal(DRIVE_MIN_DAYS_AHEAD))).status).toBe(201);
    expect((await propose('bank@test.local', proposal(1, { organisation: 'Bank Open Day' }))).status).toBe(201);
    expect((await propose('bank@test.local', proposal(0, { organisation: 'Today Drive' }))).status).toBe(422);
    expect((await propose('donor@test.local', proposal(400, { organisation: 'Far Future' }))).status).toBe(422);
  });

  it('refuses the same drive twice, and a fourth proposal while three are waiting', async () => {
    expect((await propose('donor@test.local', proposal(14))).status).toBe(201);
    const again = await propose('donor@test.local', proposal(14, { organisation: 'punjab university' }));
    expect(again.status).toBe(409);
    expect(again.body.driveId).toBeTruthy();

    for (let n = 1; n < MAX_OPEN_PROPOSALS; n++) expect((await propose('donor@test.local', proposal(14 + n))).status).toBe(201);
    const fourth = await propose('donor@test.local', proposal(30));
    expect(fourth.status).toBe(422);
    expect(fourth.body.error).toContain('proposals waiting for an answer');
  });

  it('keeps the phone number encrypted in the database', async () => {
    const res = await propose('donor@test.local', proposal());
    const row = await prisma.bloodDrive.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(row.contactPhoneEnc).toMatch(/^v1\./);
    expect(row.contactPhoneEnc).not.toContain('0300');
  });
});

describe('who is told what about a drive', () => {
  it('hides a proposal from everyone but its host and the blood bank', async () => {
    const drive = (await propose('donor@test.local', proposal())).body;
    const stranger = await makeDonorAccount();

    expect((await request(app).get(`/api/drives/${drive.id}`)).status).toBe(404);
    expect((await (await signIn(stranger.email)).get(`/api/drives/${drive.id}`)).status).toBe(404);
    expect((await (await signIn('ward-a@test.local')).get(`/api/drives/${drive.id}`)).status).toBe(404);
    expect((await publicList()).items).toEqual([]);

    const host = await (await signIn('donor@test.local')).get(`/api/drives/${drive.id}`);
    expect(host.body).toMatchObject({ viewer: 'host', isHost: true, status: 'PROPOSED' });
    expect(host.body).not.toHaveProperty('proposedBy');
    expect(host.body.can).toMatchObject({ cancel: true, approve: false, signUp: false });
  });

  it('gives the blood bank the host and the phone number, and the auditor neither phone nor email', async () => {
    const drive = (await propose('donor@test.local', proposal())).body;
    const bank = await (await signIn('bank@test.local')).get(`/api/drives/${drive.id}`);
    expect(bank.body.viewer).toBe('staff');
    expect(bank.body.proposedBy).toMatchObject({ fullName: 'donor', email: 'donor@test.local', phone: '0300-1234567' });
    expect(bank.body.can).toMatchObject({ approve: true, decline: true });

    const auditor = await (await signIn('auditor@test.local')).get(`/api/drives/${drive.id}`);
    expect(auditor.body.proposedBy).toMatchObject({ fullName: 'donor', email: null, phone: null });
    expect(auditor.body.can).toMatchObject({ approve: false, decline: false, cancel: false });
  });

  it('shows an approved drive to everyone, without naming a single person', async () => {
    const drive = await makeDrive({ hostEmail: 'donor@test.local' });
    const giver = await makeDonorAccount();
    expect((await signUp(giver.email, drive.id)).status).toBe(201);

    const visitor = await request(app).get(`/api/drives/${drive.id}`);
    expect(visitor.status).toBe(200);
    expect(visitor.body).toMatchObject({ viewer: 'public', signedUp: 1, placesLeft: 39, open: true, mySignup: null, eligibility: null });
    const text = JSON.stringify([visitor.body, await publicList()]);
    for (const secret of ['Giver Number', 'donor@test.local', 'proposedBy', 'signups', 'notes', giver.donor.id]) expect(text).not.toContain(secret);
  });

  it('lists only approved drives that are still to come, the soonest first', async () => {
    await makeDrive({ organisation: 'Later', inDays: 20 });
    await makeDrive({ organisation: 'Sooner', inDays: 8 });
    await makeDrive({ organisation: 'Today', inDays: 0 });
    await makeDrive({ organisation: 'Yesterday', inDays: -1 });
    await makeDrive({ organisation: 'Waiting', status: 'PROPOSED' });
    await makeDrive({ organisation: 'Called off', status: 'CANCELLED' });
    const res = await request(app).get('/api/drives/public');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=60');
    expect(res.body.items.map((d: { organisation: string }) => d.organisation)).toEqual(['Today', 'Sooner', 'Later']);
    expect(res.body.cities).toContain('Karachi');
  });
});

describe("the blood bank's answer", () => {
  it('lets only the blood bank and the administrator decide', async () => {
    const drive = await makeDrive({ status: 'PROPOSED' });
    for (const email of ['donor@test.local', 'auditor@test.local', 'ward-a@test.local', 'lab@test.local']) {
      const agent = await signIn(email);
      expect((await agent.post(`/api/drives/${drive.id}/approve`).send({ capacity: 30 })).status, email).toBe(403);
      expect((await agent.post(`/api/drives/${drive.id}/decline`).send({ reason: 'No team free' })).status, email).toBe(403);
      expect((await agent.post(`/api/drives/${drive.id}/complete`).send({ bagsCollected: 1 })).status, email).toBe(403);
    }
    expect((await prisma.bloodDrive.findUniqueOrThrow({ where: { id: drive.id } })).status).toBe('PROPOSED');
  });

  it('approves with a number of places, and the drive goes on the public list', async () => {
    const drive = await makeDrive({ status: 'PROPOSED', centreId: 'LHE' });
    const bank = await signIn('bank@test.local');
    expect((await bank.post(`/api/drives/${drive.id}/approve`).send({})).status).toBe(400);
    expect((await bank.post(`/api/drives/${drive.id}/approve`).send({ capacity: 30, centreId: 'XXX' })).status).toBe(400);

    const res = await bank.post(`/api/drives/${drive.id}/approve`).send({ capacity: 30, centreId: 'LYP', note: 'Team of six, two beds' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'APPROVED', capacity: 30, placesLeft: 30, open: true, decisionNote: 'Team of six, two beds', decidedBy: 'bank' });
    expect(res.body.centre.id).toBe('LYP');
    expect((await publicList()).items).toHaveLength(1);

    // A second press, or a second member of staff, finds the decision already made.
    expect((await (await signIn('bank2@test.local')).post(`/api/drives/${drive.id}/approve`).send({ capacity: 10 })).status).toBe(409);
    expect((await bank.post(`/api/drives/${drive.id}/decline`).send({ reason: 'Changed my mind' })).status).toBe(409);
    const log = await prisma.auditLog.findFirst({ where: { action: 'APPROVE', entity: 'BloodDrive', entityId: drive.id } });
    expect(log?.detail).toBe('30 places');
  });

  it('declines with a reason the host can read, and the drive stays off the public list', async () => {
    const drive = await makeDrive({ status: 'PROPOSED', hostEmail: 'donor@test.local' });
    const bank = await signIn('bank@test.local');
    expect((await bank.post(`/api/drives/${drive.id}/decline`).send({ reason: 'no' })).status).toBe(400);
    const res = await bank.post(`/api/drives/${drive.id}/decline`).send({ reason: 'No team is free that week. Please propose a day in February.' });
    expect(res.body.status).toBe('DECLINED');

    const host = await (await signIn('donor@test.local')).get(`/api/drives/${drive.id}`);
    expect(host.body.decisionNote).toContain('propose a day in February');
    expect((await request(app).get(`/api/drives/${drive.id}`)).status).toBe(404);
    expect((await publicList()).items).toEqual([]);
    expect((await bank.post('/api/drives/no-such-drive/decline').send({ reason: 'Not a drive' })).status).toBe(404);
  });

  it('will not approve a drive whose day has passed', async () => {
    const drive = await makeDrive({ status: 'PROPOSED', inDays: -2 });
    const res = await (await signIn('bank@test.local')).post(`/api/drives/${drive.id}/approve`).send({ capacity: 30 });
    expect(res.status).toBe(422);
  });
});

describe('a donor takes a place', () => {
  it('needs a donor record', async () => {
    const drive = await makeDrive();
    const res = await signUp('bank@test.local', drive.id);
    expect(res.status).toBe(422);
    expect(res.body.error).toContain('no donor record');
    expect((await request(app).post(`/api/drives/${drive.id}/signup`)).status).toBe(401);
  });

  it('gives the place, counts it, and logs it', async () => {
    const drive = await makeDrive({ capacity: 2 });
    const giver = await makeDonorAccount();
    const before = await (await signIn(giver.email)).get(`/api/drives/${drive.id}`);
    expect(before.body.can.signUp).toBe(true);
    expect(before.body.eligibility).toMatchObject({ eligible: true });

    const res = await signUp(giver.email, drive.id);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ signedUp: 1, placesLeft: 1, mySignup: { status: 'SIGNED_UP' } });
    expect(res.body.can).toMatchObject({ signUp: false, cancelSignup: true });
    expect((await signUp(giver.email, drive.id)).status).toBe(409);
    expect(await prisma.auditLog.count({ where: { action: 'DRIVE_SIGNUP', userId: giver.user.id } })).toBe(1);
  });

  it('refuses someone who may not give blood on the day of the drive', async () => {
    const drive = await makeDrive({ inDays: 10 });
    // Gave 20 days ago: on the day of the drive only 30 of the 84 days have passed.
    const recent = await makeDonorAccount({ lastGaveDaysAgo: 20 });
    const res = await signUp(recent.email, drive.id);
    expect(res.status).toBe(422);
    expect(res.body.error).toContain('Too soon after the last donation');
    const view = await (await signIn(recent.email)).get(`/api/drives/${drive.id}`);
    expect(view.body.can.signUp).toBe(false);
    expect(view.body.eligibility.eligible).toBe(false);

    // Gave 80 days ago: by the day of the drive the 84 days are over.
    const ready = await makeDonorAccount({ lastGaveDaysAgo: 80 });
    expect((await signUp(ready.email, drive.id)).status).toBe(201);
    const young = await makeDonorAccount({ dateOfBirth: `${new Date().getFullYear() - 16}-01-01` });
    expect((await signUp(young.email, drive.id)).status).toBe(422);
  });

  it('gives the last place to one of two people who reach for it at the same moment', async () => {
    const drive = await makeDrive({ capacity: 1 });
    const [a, b] = [await makeDonorAccount(), await makeDonorAccount()];
    // Sign both in first, so the two sign-ups really arrive together.
    await signIn(a.email);
    await signIn(b.email);
    const results = await Promise.all([signUp(a.email, drive.id), signUp(b.email, drive.id)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)!.body.error).toContain('full');
    expect(await prisma.driveSignup.count({ where: { driveId: drive.id, status: 'SIGNED_UP' } })).toBe(1);
  });

  it('allows one place at a time, because a person can give once in twelve weeks', async () => {
    const first = await makeDrive({ organisation: 'First College', inDays: 9 });
    const second = await makeDrive({ organisation: 'Second College', inDays: 12 });
    const giver = await makeDonorAccount();
    expect((await signUp(giver.email, first.id)).status).toBe(201);
    const res = await signUp(giver.email, second.id);
    expect(res.status).toBe(409);
    expect(res.body.error).toContain('First College');
  });

  it('lets a donor give the place up and take it again', async () => {
    const drive = await makeDrive({ capacity: 1 });
    const giver = await makeDonorAccount();
    const agent = await signIn(giver.email);
    expect((await agent.delete(`/api/drives/${drive.id}/signup`)).status).toBe(409);
    await signUp(giver.email, drive.id);

    const cancelled = await agent.delete(`/api/drives/${drive.id}/signup`);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body).toMatchObject({ signedUp: 0, placesLeft: 1, mySignup: null });
    // The place is free for someone else, and the donor may also come back.
    expect((await signUp(giver.email, drive.id)).status).toBe(201);
    expect(await prisma.driveSignup.count({ where: { driveId: drive.id } })).toBe(1);
  });

  it('is closed for a drive that is not approved, is over, or does not exist', async () => {
    const giver = await makeDonorAccount();
    const proposed = await makeDrive({ status: 'PROPOSED' });
    const cancelled = await makeDrive({ status: 'CANCELLED' });
    const past = await makeDrive({ inDays: -1 });
    expect((await signUp(giver.email, proposed.id)).status).toBe(404);
    expect((await signUp(giver.email, cancelled.id)).status).toBe(409);
    expect((await signUp(giver.email, past.id)).status).toBe(409);
    expect((await signUp(giver.email, 'no-such-drive')).status).toBe(404);
  });

  it("shows a donor their places and a host their drives under 'mine'", async () => {
    const giver = await makeDonorAccount();
    const drive = await makeDrive({ hostEmail: giver.email, organisation: 'My Own Company' });
    await signUp(giver.email, drive.id);
    const res = await (await signIn(giver.email)).get('/api/drives/mine');
    expect(res.body.hasDonorRecord).toBe(true);
    expect(res.body.hosting).toHaveLength(1);
    expect(res.body.hosting[0]).toMatchObject({ organisation: 'My Own Company', signedUp: 1 });
    expect(res.body.signups[0]).toMatchObject({ organisation: 'My Own Company', signup: { status: 'SIGNED_UP' } });
    const other = await (await signIn('ward-a@test.local')).get('/api/drives/mine');
    expect(other.body).toMatchObject({ hasDonorRecord: false, hosting: [], signups: [] });
  });
});

describe('calling a drive off', () => {
  it('lets the host withdraw a proposal without giving a reason', async () => {
    const drive = await makeDrive({ status: 'PROPOSED', hostEmail: 'donor@test.local' });
    const res = await (await signIn('donor@test.local')).post(`/api/drives/${drive.id}/cancel`).send({});
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('CANCELLED');
  });

  it('asks for a reason once the drive is public, and shows it to the people signed up', async () => {
    const drive = await makeDrive({ hostEmail: 'donor@test.local' });
    const giver = await makeDonorAccount();
    await signUp(giver.email, drive.id);
    const bank = await signIn('bank@test.local');
    expect((await bank.post(`/api/drives/${drive.id}/cancel`).send({})).status).toBe(400);
    const res = await bank.post(`/api/drives/${drive.id}/cancel`).send({ reason: 'The hall is closed for repairs' });
    expect(res.body.status).toBe('CANCELLED');
    expect((await publicList()).items).toEqual([]);

    const seen = await (await signIn(giver.email)).get(`/api/drives/${drive.id}`);
    expect(seen.body).toMatchObject({ status: 'CANCELLED', open: false, mySignup: { status: 'SIGNED_UP' } });
    expect(seen.body.can).toMatchObject({ signUp: false, cancelSignup: false });
    expect((await bank.post(`/api/drives/${drive.id}/cancel`).send({ reason: 'Again, to be sure' })).status).toBe(409);
  });

  it("answers 'not found' to anyone else, so the address of a proposal tells them nothing", async () => {
    const drive = await makeDrive({ status: 'PROPOSED', hostEmail: 'donor@test.local' });
    const stranger = await makeDonorAccount();
    for (const email of [stranger.email, 'auditor@test.local', 'ward-a@test.local']) {
      expect((await (await signIn(email)).post(`/api/drives/${drive.id}/cancel`).send({ reason: 'Not mine to cancel' })).status, email).toBe(404);
    }
    expect((await prisma.bloodDrive.findUniqueOrThrow({ where: { id: drive.id } })).status).toBe('PROPOSED');
  });
});

describe('the day of the drive', () => {
  it('waits for the day before anyone is marked or the drive is closed', async () => {
    const drive = await makeDrive({ inDays: 3 });
    const giver = await makeDonorAccount();
    await signUp(giver.email, drive.id);
    const signup = await prisma.driveSignup.findFirstOrThrow({ where: { driveId: drive.id } });
    const bank = await signIn('bank@test.local');
    expect((await bank.post(`/api/drives/${drive.id}/signups/${signup.id}`).send({ status: 'ATTENDED' })).status).toBe(422);
    expect((await bank.post(`/api/drives/${drive.id}/complete`).send({ bagsCollected: 5 })).status).toBe(422);
  });

  it('marks who came, then closes the drive with the bags collected', async () => {
    const drive = await makeDrive({ inDays: 5 });
    const [came, stayedAway, changedMind] = [await makeDonorAccount({ group: 'A+' }), await makeDonorAccount(), await makeDonorAccount()];
    await signUp(came.email, drive.id);
    await signUp(stayedAway.email, drive.id);
    await signUp(changedMind.email, drive.id);
    await (await signIn(changedMind.email)).delete(`/api/drives/${drive.id}/signup`);
    // The day arrives.
    await prisma.bloodDrive.update({ where: { id: drive.id }, data: { day: bankToday() } });

    const bank = await signIn('bank@test.local');
    const list = (await bank.get(`/api/drives/${drive.id}`)).body;
    expect(list.can).toMatchObject({ markAttendance: true, complete: true });
    expect(list.signups).toHaveLength(3);
    const of = (name: string) => list.signups.find((s: { donor: { fullName: string } }) => s.donor.fullName === name) as { id: string; status: string; donor: { bloodGroup: string } };
    expect(of(came.user.fullName).donor.bloodGroup).toBe('A+');

    const marked = await bank.post(`/api/drives/${drive.id}/signups/${of(came.user.fullName).id}`).send({ status: 'ATTENDED' });
    expect(marked.status).toBe(200);
    expect((await bank.post(`/api/drives/${drive.id}/signups/${of(changedMind.user.fullName).id}`).send({ status: 'ATTENDED' })).status).toBe(409);
    expect((await bank.post(`/api/drives/${drive.id}/signups/${of(came.user.fullName).id}`).send({ status: 'MAYBE' })).status).toBe(400);
    expect((await (await signIn('auditor@test.local')).post(`/api/drives/${drive.id}/signups/${of(came.user.fullName).id}`).send({ status: 'NO_SHOW' })).status).toBe(403);

    const done = await bank.post(`/api/drives/${drive.id}/complete`).send({ bagsCollected: 1 });
    expect(done.body).toMatchObject({ status: 'COMPLETED', bagsCollected: 1, open: false });
    const statuses = Object.fromEntries(done.body.signups.map((s: { status: string; donor: { fullName: string } }) => [s.donor.fullName, s.status]));
    expect(statuses).toEqual({ [came.user.fullName]: 'ATTENDED', [stayedAway.user.fullName]: 'NO_SHOW', [changedMind.user.fullName]: 'CANCELLED' });
    expect((await bank.post(`/api/drives/${drive.id}/complete`).send({ bagsCollected: 2 })).status).toBe(409);
  });
});

describe("the blood bank's lists", () => {
  it('sorts drives into waiting, upcoming and past, and counts the work to do', async () => {
    await makeDrive({ organisation: 'Waiting One', status: 'PROPOSED' });
    await makeDrive({ organisation: 'Coming Soon', inDays: 3 });
    await makeDrive({ organisation: 'Coming Later', inDays: 30 });
    await makeDrive({ organisation: 'Not Closed Yet', inDays: -2 });
    await makeDrive({ organisation: 'All Done', status: 'COMPLETED', inDays: -9 });
    const bank = await signIn('bank@test.local');
    const names = async (view: string) => (await bank.get(`/api/drives?view=${view}`)).body.items.map((d: { organisation: string }) => d.organisation);
    expect(await names('waiting')).toEqual(['Waiting One']);
    expect(await names('upcoming')).toEqual(['Coming Soon', 'Coming Later']);
    expect(await names('past')).toEqual(['Not Closed Yet', 'All Done']);
    expect(await names('all')).toHaveLength(5);
    expect((await bank.get('/api/drives?view=nonsense')).status).toBe(400);
    expect((await bank.get('/api/drives/summary')).body).toEqual({ waiting: 1, upcoming: 2, thisWeek: 1, toClose: 1 });

    expect((await (await signIn('auditor@test.local')).get('/api/drives')).status).toBe(200);
    for (const email of ['donor@test.local', 'ward-a@test.local', 'lab@test.local']) {
      expect((await (await signIn(email)).get('/api/drives')).status, email).toBe(403);
      expect((await (await signIn(email)).get('/api/drives/summary')).status, email).toBe(403);
    }
  });
});
