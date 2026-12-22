// Tests for the family circle: that it is private to the account that keeps
// it, that names are encrypted, and that "find a match" gives the right
// people and only rough numbers about anyone else. They need a throwaway
// PostgreSQL database in DATABASE_URL.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';

const { createApp } = await import('./app.js');
const { prisma } = await import('./lib/prisma.js');
const { MAX_FAMILY_MEMBERS } = await import('./lib/matchRules.js');
const { emptyDatabase, emptySupply } = await import('./test-support/db.js');
const { donorSession, emptyDonors, makeDonor } = await import('./test-support/matching.js');
const { freshAddress, makeBag, makeStaff, sessions } = await import('./test-support/supply.js');
const app = createApp();
const signIn = sessions(app);

type Agent = Awaited<ReturnType<typeof donorSession>>;
let sara: Agent;
let omar: Agent;

const person = (changes: object = {}) => ({ name: 'Ammi', relation: 'PARENT', bloodGroup: 'A+', city: 'Lahore', ...changes });
const add = (who: Agent, changes: object = {}) => who.post('/api/family').set('X-Forwarded-For', freshAddress()).send(person(changes));

beforeAll(async () => {
  await emptyDatabase();
  await makeStaff();
});

beforeEach(async () => {
  await emptySupply();
  await emptyDonors();
  await makeDonor({ name: 'Sara Owner', group: 'O+', email: 'sara@donors.test' });
  await makeDonor({ name: 'Omar Other', group: 'B+', email: 'omar@donors.test', gaveDaysAgo: 20 });
  sara = await donorSession(app, 'sara@donors.test');
  omar = await donorSession(app, 'omar@donors.test');
});

afterAll(async () => {
  await emptyDatabase();
  await prisma.$disconnect();
});

describe('keeping a family circle', () => {
  it('saves a person and lists them, with my own record alongside', async () => {
    const created = await add(sara);
    expect(created.status).toBe(201);
    expect(created.body).toEqual({ id: expect.any(String), name: 'Ammi', relation: 'PARENT', bloodGroup: 'A+', city: 'Lahore' });

    const list = await sara.get('/api/family');
    expect(list.status).toBe(200);
    expect(list.headers['cache-control']).toBe('no-store');
    expect(list.body.members).toEqual([created.body]);
    expect(list.body.me).toEqual({ bloodGroup: 'O+', city: 'Lahore', eligibility: { eligible: true, reason: 'Eligible to donate' } });
    expect(list.body.limit).toBe(MAX_FAMILY_MEMBERS);
    expect(list.body.relations).toContain('SIBLING');
  });

  it('stores the name encrypted', async () => {
    await add(sara, { name: 'Khadija Bibi' });
    const row = await prisma.familyMember.findFirstOrThrow();
    expect(row.nameEnc.startsWith('v1.')).toBe(true);
    expect(row.nameEnc).not.toContain('Khadija');
    // The audit log notes that a row was added, and not who is in it.
    const logged = await prisma.auditLog.findFirstOrThrow({ where: { entity: 'FamilyMember' } });
    expect(JSON.stringify(logged)).not.toContain('Khadija');
  });

  it('accepts a person whose blood group or city is not known yet', async () => {
    const res = await add(sara, { bloodGroup: null, city: null });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ bloodGroup: null, city: null });
  });

  it('changes and removes a person', async () => {
    const id = (await add(sara)).body.id;
    const changed = await sara.put(`/api/family/${id}`).send(person({ name: 'Ammi jaan', bloodGroup: 'AB-', city: 'rawalpindi' }));
    expect(changed.body).toMatchObject({ name: 'Ammi jaan', bloodGroup: 'AB-', city: 'Rawalpindi' });
    expect((await sara.delete(`/api/family/${id}`)).status).toBe(204);
    expect((await sara.get('/api/family')).body.members).toEqual([]);
    expect((await sara.delete(`/api/family/${id}`)).status).toBe(404);
  });

  it('refuses details that do not belong in it', async () => {
    for (const [changes, message] of [
      [{ name: '' }, /Enter a name/],
      [{ name: 'x'.repeat(41) }, /under 40/],
      [{ name: 'Abbu 35202-1234567-1' }, /CNIC or a phone number/],
      [{ name: 'Bhai 03001234567' }, /CNIC or a phone number/],
      [{ relation: 'BOSS' }, /how you know/],
      [{ bloodGroup: 'Z+' }, /blood group/],
      [{ city: 'Atlantis' }, /city from the list/],
    ] as const) {
      const res = await add(sara, changes);
      expect(res.status, JSON.stringify(changes)).toBe(400);
      expect(res.body.error).toMatch(message);
    }
    expect(await prisma.familyMember.count()).toBe(0);
  });

  it(`holds up to ${MAX_FAMILY_MEMBERS} people`, async () => {
    for (let i = 0; i < MAX_FAMILY_MEMBERS; i++) expect((await add(sara, { name: `Person ${i}` })).status).toBe(201);
    const extra = await add(sara, { name: 'One too many' });
    expect(extra.status).toBe(409);
    expect(extra.body.error).toMatch(/up to 12 people/);
  });
});

describe('a circle is private', () => {
  it('cannot be read, changed, matched or removed from another account', async () => {
    const id = (await add(sara, { name: 'Private Person' })).body.id;
    expect((await omar.get('/api/family')).body.members).toEqual([]);
    expect((await omar.put(`/api/family/${id}`).send(person({ name: 'Changed' }))).status).toBe(404);
    expect((await omar.get(`/api/family/${id}/match`)).status).toBe(404);
    expect((await omar.delete(`/api/family/${id}`)).status).toBe(404);
    expect((await sara.get('/api/family')).body.members[0].name).toBe('Private Person');
  });

  it('is closed to every staff role, and to visitors', async () => {
    const id = (await add(sara)).body.id;
    for (const email of ['admin@test.local', 'bank@test.local', 'lab@test.local', 'auditor@test.local', 'ward-a@test.local']) {
      const staff = await signIn(email);
      expect((await staff.get('/api/family')).status, email).toBe(403);
      expect((await staff.get(`/api/family/${id}/match`)).status, email).toBe(403);
      expect((await staff.post('/api/family').send(person())).status, email).toBe(403);
    }
    expect((await request(app).get('/api/family')).status).toBe(401);
  });
});

describe('finding a match for someone in the circle', () => {
  it('lists the groups the person can be given and who in the circle has one', async () => {
    const patient = (await add(sara, { name: 'Abbu', bloodGroup: 'A+' })).body.id;
    await add(sara, { name: 'Bhai', relation: 'SIBLING', bloodGroup: 'A-' });
    await add(sara, { name: 'Phuppo', relation: 'RELATIVE', bloodGroup: 'B+' });
    await add(sara, { name: 'Dost', relation: 'FRIEND', bloodGroup: null });

    const res = await sara.get(`/api/family/${patient}/match`);
    expect(res.status).toBe(200);
    expect(res.body.member).toMatchObject({ name: 'Abbu', bloodGroup: 'A+' });
    // Own group first, O negative last.
    expect(res.body.groups).toEqual(['A+', 'A-', 'O+', 'O-']);
    expect(res.body.circle).toEqual([
      { id: expect.any(String), name: 'Bhai', relation: 'SIBLING', bloodGroup: 'A-', ableToGiveNow: null, note: null },
      { id: 'me', name: 'You', relation: 'SELF', bloodGroup: 'O+', ableToGiveNow: true, note: 'Eligible to donate' },
    ]);
    expect(res.body.unknownGroups).toBe(1);
  });

  it('says when I am the match but may not give yet', async () => {
    const patient = (await add(omar, { name: 'Beti', relation: 'CHILD', bloodGroup: 'AB+' })).body.id;
    const res = await omar.get(`/api/family/${patient}/match`);
    expect(res.body.circle).toHaveLength(1);
    expect(res.body.circle[0]).toMatchObject({ id: 'me', bloodGroup: 'B+', ableToGiveNow: false });
    expect(res.body.circle[0].note).toMatch(/Too soon after the last donation/);
  });

  it('gives the blood bank’s stock as levels, not as numbers of bags', async () => {
    for (let i = 0; i < 6; i++) await makeBag({ group: 'A+' });
    await makeBag({ group: 'O-' });
    const patient = (await add(sara, { bloodGroup: 'A+' })).body.id;
    const res = await sara.get(`/api/family/${patient}/match`);
    expect(res.body.bank).toEqual([
      { bloodGroup: 'A+', level: 'OK' },
      { bloodGroup: 'A-', level: 'OUT' },
      { bloodGroup: 'O+', level: 'OUT' },
      { bloodGroup: 'O-', level: 'LOW' },
    ]);
  });

  it('gives the number of matching donors nearby only roughly, and leaves me out', async () => {
    const patient = (await add(sara, { bloodGroup: 'O+', city: 'Islamabad' })).body.id;
    const nearby = async () => (await sara.get(`/api/family/${patient}/match`)).body.donorsNearby;
    expect(await nearby()).toEqual({ city: 'Islamabad', nearby: ['Rawalpindi'], band: 'NONE', atLeast: 0 });

    for (let i = 0; i < 3; i++) await makeDonor({ name: `Hidden Donor ${i}`, city: 'Rawalpindi' });
    expect(await nearby()).toMatchObject({ band: 'FEW', atLeast: 1 });

    for (let i = 0; i < 9; i++) await makeDonor({ name: `Hidden Donor ${i + 3}`, city: 'Islamabad' });
    const res = await sara.get(`/api/family/${patient}/match`);
    expect(res.body.donorsNearby).toMatchObject({ band: 'ABOUT', atLeast: 10 }); // 12 donors, said as "10 or more"
    expect(JSON.stringify(res.body)).not.toContain('Hidden Donor');

    // In my own city I am a matching donor myself, and I am not counted.
    const local = (await add(sara, { name: 'Local', bloodGroup: 'O+', city: 'Lahore' })).body.id;
    expect((await sara.get(`/api/family/${local}/match`)).body.donorsNearby).toMatchObject({ city: 'Lahore', band: 'NONE' });
  });

  it('asks for the blood group first when it is not known', async () => {
    const patient = (await add(sara, { bloodGroup: null })).body.id;
    const res = await sara.get(`/api/family/${patient}/match`);
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/blood group first/);
  });
});
