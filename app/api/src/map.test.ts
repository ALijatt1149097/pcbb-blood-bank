// Tests for the map: where things are, how far apart, which centre holds a
// bag, and that a visitor is told levels while staff are told numbers.
// They need a throwaway PostgreSQL database in DATABASE_URL.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';

const { createApp } = await import('./app.js');
const { prisma } = await import('./lib/prisma.js');
const { CENTRES } = await import('./lib/centres.js');
const { centreIdForLocation, centrePoint, CITIES, cityPoint, distanceKm, MAIN_CENTRE_ID, nearestCentre } = await import('./lib/geo.js');
const { newUnitData } = await import('./lib/stock.js');
const { CENTRE_LOW_STOCK_UNITS, mapData } = await import('./routes/map.js');
const { emptyDatabase, emptySupply } = await import('./test-support/db.js');
const { makeDonorAccount, makeDrive, removeDonorAccounts } = await import('./test-support/outreach.js');
const { makeBag, makeStaff, sessions } = await import('./test-support/supply.js');
const app = createApp();
const signIn = sessions(app);

type CentreOnMap = { id: string; main: boolean; total?: number; stock: { bloodGroup: string; level: string; available?: number }[] };
const centre = (body: { centres: CentreOnMap[] }, id: string) => body.centres.find((c) => c.id === id)!;
const group = (c: CentreOnMap, bloodGroup: string) => c.stock.find((g) => g.bloodGroup === bloodGroup)!;
/** Puts a bag in one centre's fridge. */
const bagAt = async (centreId: string | null, options: Parameters<typeof makeBag>[0] = {}) => {
  const bag = await makeBag(options);
  await prisma.bloodUnit.update({ where: { id: bag.id }, data: { centreId } });
};

beforeAll(async () => {
  await emptyDatabase();
  await makeStaff();
});

beforeEach(async () => {
  await emptySupply();
  await removeDonorAccounts();
  mapData.forget();
});

afterAll(async () => {
  await emptyDatabase();
  await prisma.$disconnect();
});

describe('places and distances', () => {
  it('knows where every centre is', () => {
    expect(CENTRES.length).toBeGreaterThanOrEqual(8);
    for (const c of CENTRES) {
      const point = centrePoint(c);
      // Inside the box that holds Pakistan.
      expect(point.latitude, c.id).toBeGreaterThan(23);
      expect(point.latitude, c.id).toBeLessThan(38);
      expect(point.longitude, c.id).toBeGreaterThan(60);
      expect(point.longitude, c.id).toBeLessThan(78);
    }
    expect(CENTRES.some((c) => c.id === MAIN_CENTRE_ID)).toBe(true);
  });

  it('measures the distance over the ground', () => {
    // Lahore to Karachi is about 1,030 km in a straight line.
    const far = distanceKm(CITIES.Lahore!, CITIES.Karachi!);
    expect(far).toBeGreaterThan(1000);
    expect(far).toBeLessThan(1060);
    expect(distanceKm(CITIES.Islamabad!, CITIES.Rawalpindi!)).toBeLessThan(20);
    expect(distanceKm(CITIES.Multan!, CITIES.Multan!)).toBe(0);
    expect(cityPoint(' KARACHI ')).toEqual(CITIES.Karachi);
    expect(cityPoint('Atlantis')).toBeUndefined();
  });

  it('finds the nearest centre to a city that has none', () => {
    expect(nearestCentre(CITIES.Hyderabad!).id).toBe('KHI');
    expect(nearestCentre(CITIES.Sialkot!).id).toBe('LHE');
    expect(nearestCentre(CITIES.Mardan!).id).toBe('PEW');
    expect(nearestCentre(CITIES.Quetta!).id).toBe('UET');
  });

  it("puts a new bag in the centre named by the donation's place, and in the main bank otherwise", () => {
    expect(centreIdForLocation('PCBB Lahore Centre')).toBe('LHE');
    expect(centreIdForLocation('pcbb karachi centre')).toBe('KHI');
    expect(centreIdForLocation('University blood camp, Multan')).toBe('MUX');
    expect(centreIdForLocation('PCBB Central Blood Bank')).toBe(MAIN_CENTRE_ID);
    expect(centreIdForLocation('')).toBe(MAIN_CENTRE_ID);
    expect(centreIdForLocation(null)).toBe(MAIN_CENTRE_ID);
    const donation = { id: 'd1', serial: 7, donatedAt: new Date('2026-12-01'), location: 'PCBB Peshawar Centre' };
    expect(newUnitData(donation, 'O+').centreId).toBe('PEW');
  });
});

describe('the map for a visitor', () => {
  it('answers without a login, with every centre, the hospitals and the cities', async () => {
    const res = await request(app).get('/api/map');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=60');
    expect(res.body.counts).toBe(false);
    expect(res.body.centres).toHaveLength(CENTRES.length);
    expect(res.body.centres.filter((c: CentreOnMap) => c.main).map((c: CentreOnMap) => c.id)).toEqual([MAIN_CENTRE_ID]);
    expect(centre(res.body, 'KHI')).toMatchObject({ name: 'PCBB Karachi Centre', city: 'Karachi', latitude: 24.8607, longitude: 67.0011 });
    // The test hospitals are in Lahore and Karachi.
    expect(res.body.hospitals.map((h: { name: string }) => h.name)).toEqual(['Hospital A', 'Hospital B']);
    expect(res.body.hospitals[0]).toMatchObject({ city: 'Lahore', latitude: 31.5204 });
    expect(res.body.cities.length).toBeGreaterThanOrEqual(15);
  });

  it('tells a visitor the level of each group at each centre, never the number of bags', async () => {
    for (let n = 0; n < CENTRE_LOW_STOCK_UNITS; n++) await bagAt('LHE', { group: 'O+' });
    await bagAt('LHE', { group: 'A-' });
    const res = await request(app).get('/api/map');
    const lahore = centre(res.body, 'LHE');
    expect(group(lahore, 'O+')).toEqual({ bloodGroup: 'O+', level: 'OK' });
    expect(group(lahore, 'A-')).toEqual({ bloodGroup: 'A-', level: 'LOW' });
    expect(group(lahore, 'B+')).toEqual({ bloodGroup: 'B+', level: 'OUT' });
    expect(lahore).not.toHaveProperty('total');
    expect(JSON.stringify(res.body)).not.toContain('"available"');

    // A donor is a member of the public here too.
    const giver = await makeDonorAccount();
    const asDonor = await (await signIn(giver.email)).get('/api/map');
    expect(asDonor.body.counts).toBe(false);
    expect(JSON.stringify(asDonor.body)).not.toContain('"available"');
    expect(asDonor.headers['cache-control']).toBe('private, no-store');
  });

  it('gives staff and hospitals the numbers', async () => {
    await bagAt('KHI', { group: 'B+' });
    await bagAt('KHI', { group: 'B+' });
    for (const email of ['bank@test.local', 'lab@test.local', 'auditor@test.local', 'ward-a@test.local', 'admin@test.local']) {
      const res = await (await signIn(email)).get('/api/map');
      expect(res.body.counts, email).toBe(true);
      expect(group(centre(res.body, 'KHI'), 'B+'), email).toEqual({ bloodGroup: 'B+', available: 2, level: 'LOW' });
      expect(centre(res.body, 'KHI').total, email).toBe(2);
      expect(res.headers['cache-control'], email).toBe('private, no-store');
    }
  });

  it('counts only usable bags, and bags with no centre at the main bank', async () => {
    await bagAt(null, { group: 'AB+' });
    await bagAt('MUX', { group: 'AB+' });
    await bagAt('MUX', { group: 'AB+', status: 'QUARANTINE' });
    await bagAt('MUX', { group: 'AB+', status: 'RESERVED' });
    await bagAt('MUX', { group: 'AB+', daysOld: 40 }); // past its expiry date
    const res = await (await signIn('bank@test.local')).get('/api/map');
    expect(group(centre(res.body, MAIN_CENTRE_ID), 'AB+').available).toBe(1);
    expect(group(centre(res.body, 'MUX'), 'AB+').available).toBe(1);
  });

  it('shows the drives people can come to, and names the groups most needed', async () => {
    await makeDrive({ organisation: 'Open College', city: 'Hyderabad', centreId: 'KHI', inDays: 6 });
    await makeDrive({ organisation: 'Still A Proposal', status: 'PROPOSED' });
    for (let n = 0; n < 6; n++) await bagAt('LHE', { group: 'O+' });
    const res = await request(app).get('/api/map');
    expect(res.body.drives).toHaveLength(1);
    expect(res.body.drives[0]).toMatchObject({ organisation: 'Open College', city: 'Hyderabad', latitude: 25.396, placesLeft: 40 });
    // Every group but O+ has nothing in stock, so every one of them is needed.
    expect(res.body.mostNeeded).toHaveLength(7);
    expect(res.body.mostNeeded).not.toContain('O+');
    const text = JSON.stringify(res.body);
    for (const secret of ['proposedBy', 'donor@test.local', 'Donor Number']) expect(text).not.toContain(secret);
  });
});
