// Tests for donations given for a public appeal or a direct request: that
// the donation goes on the donor's record only when both people say it
// happened, what follows from the record (the twelve weeks, the gift, the
// points, rides), and what neither side can do alone. They need a throwaway
// PostgreSQL database in DATABASE_URL.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';

const { createApp } = await import('./app.js');
const { prisma } = await import('./lib/prisma.js');
const { addDays, bankToday, dayString } = await import('./lib/dates.js');
const { gaveDayProblem } = await import('./lib/appealDonations.js');
const { donationView } = await import('./lib/donorRecord.js');
const rules = await import('./lib/rules.js');
const { emptyAppeals, emptyCare, emptyDatabase, emptySupply } = await import('./test-support/db.js');
const { makeAppeal, makePerson } = await import('./test-support/appeals.js');
const { freshAddress, makeStaff, sessions } = await import('./test-support/supply.js');
const app = createApp();
const signIn = sessions(app);

type Person = Awaited<ReturnType<typeof makePerson>>;
const day = (days: number) => dayString(addDays(bankToday(), days))!;
// Asma posts appeals. Omar and Bina are donors. Sana is somebody else.
let asma: Person, omar: Person, bina: Person, sana: Person;

const as = async (email: string) => {
  const agent = await signIn(email);
  return {
    get: (path: string) => agent.get(path).set('X-Forwarded-For', freshAddress()),
    post: (path: string, body: object = {}) => agent.post(path).set('X-Forwarded-For', freshAddress()).send(body),
  };
};
const see = async (id: string, email: string) => (await (await as(email)).get(`/api/appeals/${id}`)).body;

/** An appeal by Asma with Omar's offer standing on it. Returns the two ids. */
async function offered(options: Parameters<typeof makeAppeal>[1] = {}, donor = omar) {
  const appeal = await makeAppeal(asma.userId, { group: 'A+', ...options });
  const res = await (await as(donor.email)).post(`/api/appeals/${appeal.id}/offers`, { agree: true });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const offer = await prisma.appealOffer.findFirstOrThrow({ where: { appealId: appeal.id, donorId: donor.donorId! } });
  return { id: appeal.id, offerId: offer.id };
}
const ownerSays = async (id: string, offerId: string, body: object = {}) =>
  (await as(asma.email)).post(`/api/appeals/${id}/offers/${offerId}/mark`, { status: 'DONATED', ...body });
const donorSays = async (id: string, email = omar.email, body: object = {}) =>
  (await as(email)).post(`/api/appeals/${id}/offers/gave`, { confirm: true, ...body });
const donationsOf = (person: Person) => prisma.donation.findMany({ where: { donorId: person.donorId! }, include: { unit: true, gift: true } });

beforeAll(async () => {
  await emptyDatabase();
  await makeStaff();
  asma = await makePerson('Asma Poster', { group: 'A+' });
  omar = await makePerson('Omar Donor', { group: 'O-' });
  bina = await makePerson('Bina Donor', { group: 'A+' });
  sana = await makePerson('Sana Other', { group: 'O-' });
});

beforeEach(async () => {
  await emptyCare();
  await emptyAppeals();
  await prisma.donation.deleteMany();
  await prisma.donor.updateMany({ data: { lastDonationAt: null } });
  await prisma.auditLog.deleteMany();
});

afterAll(async () => {
  await emptySupply();
  await emptyDatabase();
  await prisma.$disconnect();
});

describe('a donation given for an appeal', () => {
  it('goes on the donor\'s record when the owner says it and the donor confirms', async () => {
    const { id, offerId } = await offered();
    const first = await ownerSays(id, offerId);
    expect(first.status).toBe(200);
    expect(first.body.unitsDonated).toBe(1);
    expect(first.body.viewer.offers[0]).toMatchObject({ gave: 'WAITING_FOR_DONOR', donatedOn: day(0) });
    // One side is not enough: nothing is on the record yet.
    expect(await donationsOf(omar)).toHaveLength(0);

    const waiting = await see(id, omar.email);
    expect(waiting.viewer.offer.gave).toMatchObject({ state: 'WAITING_FOR_DONOR', on: day(0) });
    expect(waiting.viewer.can).toMatchObject({ confirmGave: true, denyGave: true, sayGave: false });

    const second = await donorSays(id);
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    expect(second.body.viewer.offer.gave).toMatchObject({ state: 'RECORDED', gift: true, problem: null });
    expect(second.body.viewer.can).toMatchObject({ confirmGave: false, denyGave: false });

    const [donation] = await donationsOf(omar);
    expect(dayString(donation.donatedAt)).toBe(day(0));
    expect(donation).toMatchObject({ appealOfferId: offerId, location: 'Jinnah Hospital, Lahore', recordedById: null, volumeMl: rules.DONATION_VOLUME_ML.usual });
    expect(donation.notes).toMatch(/APL-\d{4}-\d{6}/);
    // The blood went to the patient: no bag enters PCBB's stock.
    expect(donation.unit).toBeNull();
    // The thank-you gift comes with it, as at the blood bank's own counter.
    expect(donation.gift).not.toBeNull();
    const donor = await prisma.donor.findUniqueOrThrow({ where: { id: omar.donorId! } });
    expect(dayString(donor.lastDonationAt)).toBe(day(0));

    const log = await prisma.auditLog.findMany({ where: { action: { in: ['CREATE', 'GIFT_ISSUED', 'DONATION_CONFIRMED'] } } });
    expect(log.map((line) => `${line.action} ${line.entity}`).sort()).toEqual(['CREATE Donation', 'DONATION_CONFIRMED Appeal', 'GIFT_ISSUED GiftVoucher']);
  });

  it('works the other way round: the donor says it first, the owner confirms', async () => {
    const { id, offerId } = await offered();
    const first = await donorSays(id, omar.email, { donatedOn: day(0) });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body.viewer.offer.gave.state).toBe('WAITING_FOR_OWNER');
    expect(first.body.viewer.can).toMatchObject({ takeBackGave: true, sayGave: false });
    expect(await donationsOf(omar)).toHaveLength(0);
    // Saying it twice changes nothing.
    expect((await donorSays(id)).status).toBe(409);

    const owner = await see(id, asma.email);
    expect(owner.viewer.offers[0]).toMatchObject({ gave: 'WAITING_FOR_OWNER', donatedOn: day(0), can: { gave: true, notNeeded: false } });

    const second = await ownerSays(id, offerId);
    expect(second.body.viewer.offers[0]).toMatchObject({ status: 'DONATED', gave: 'RECORDED', can: { undo: false } });
    expect(await donationsOf(omar)).toHaveLength(1);
  });

  it('lets the owner confirm a donor\'s word after the appeal has ended, and nothing else', async () => {
    const { id, offerId } = await offered();
    await donorSays(id);
    await (await as(asma.email)).post(`/api/appeals/${id}/close`, { outcome: 'FULFILLED' });
    const path = `/api/appeals/${id}/offers/${offerId}/mark`;
    expect((await (await as(asma.email)).post(path, { status: 'NOT_NEEDED' })).status).toBe(409);
    expect((await ownerSays(id, offerId)).status).toBe(200);
    expect(await donationsOf(omar)).toHaveLength(1);
  });

  it('counts for the twelve weeks: the donor cannot offer again until then', async () => {
    const { id, offerId } = await offered();
    await ownerSays(id, offerId);
    await donorSays(id);
    const next = await makeAppeal(asma.userId, { group: 'A+', hospitalName: 'Mayo Hospital' });
    const res = await (await as(omar.email)).post(`/api/appeals/${next.id}/offers`, { agree: true });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/Too soon after the last donation/);
  });

  it('shows on the donor\'s own record without a bag number, and earns points', async () => {
    const { id, offerId } = await offered();
    await ownerSays(id, offerId);
    await donorSays(id);
    const donor = await as(omar.email);
    const [row] = await donationsOf(omar);
    expect(donationView(row)).toMatchObject({ bagNumber: null, forAppeal: true, location: 'Jinnah Hospital, Lahore' });
    // A donation taken at the blood bank keeps its bag number.
    expect(donationView({ ...row, appealOfferId: null })).toMatchObject({ bagNumber: expect.stringMatching(/^PCBB-/), forAppeal: false });
    const rewards = await donor.get('/api/rewards');
    expect(rewards.status).toBe(200);
    expect(rewards.body.donations).toBe(1);
    const gifts = await donor.get('/api/gifts');
    expect(JSON.stringify(gifts.body)).toMatch(/FRUIT-/);
  });

  it('clears the "rides without a donation" rule, like any other donation', async () => {
    const { rideOptions } = await import('./lib/rides.js');
    const donor = () => prisma.donor.findUniqueOrThrow({ where: { id: omar.donorId! } });
    // Two rides to a centre, each two days ago, and no donation after them.
    for (const ref of ['t-1', 't-2']) {
      await prisma.ride.create({
        data: {
          donorId: omar.donorId!, direction: 'TO_CENTRE', centreId: 'LHE', addressEnc: 'x', partner: 'BYKEA', partnerRef: ref, pickupAt: addDays(new Date(), -2),
          distanceKm: 5, fareRupees: 300, consentAt: new Date(), status: 'COMPLETED', completedAt: addDays(new Date(), -2),
        },
      });
    }
    expect((await rideOptions(await donor())).toCentre.reason).toMatch(/without a donation being recorded/);
    const { id, offerId } = await offered();
    await ownerSays(id, offerId);
    await donorSays(id);
    expect((await rideOptions(await donor())).toCentre.reason).not.toMatch(/without a donation being recorded/);
  });
});

describe('what neither side can do alone', () => {
  it('the donor can say no, and then nothing goes on the record', async () => {
    const { id, offerId } = await offered();
    await ownerSays(id, offerId);
    const no = await (await as(omar.email)).post(`/api/appeals/${id}/offers/not-given`);
    expect(no.status).toBe(200);
    expect(no.body.viewer.offer.gave.state).toBe('DONOR_SAYS_NO');
    expect(await donationsOf(omar)).toHaveLength(0);
    // The owner sees that the donor disagrees, and so does the blood bank.
    expect((await see(id, asma.email)).viewer.offers[0].gave).toBe('DONOR_SAYS_NO');
    expect((await see(id, 'bank@test.local')).viewer.moderation.gave).toEqual({ recorded: 0, waiting: 0, disputed: 1 });
    // A wrong press: the donor can still say yes afterwards.
    expect((await donorSays(id)).body.viewer.offer.gave.state).toBe('RECORDED');
    expect(await prisma.appealOffer.findUniqueOrThrow({ where: { id: offerId } })).toMatchObject({ donorDeniedAt: null });
  });

  it('the donor can take their own word back while the owner has not answered', async () => {
    const { id } = await offered();
    await donorSays(id);
    const back = await (await as(omar.email)).post(`/api/appeals/${id}/offers/not-given`);
    expect(back.body.viewer.offer.gave.state).toBe('NONE');
    expect(back.body.viewer.can.sayGave).toBe(true);
    expect((await (await as(omar.email)).post(`/api/appeals/${id}/offers/not-given`)).status).toBe(409);
  });

  it('the owner can undo before the donor confirms, and not after', async () => {
    const { id, offerId } = await offered();
    const path = `/api/appeals/${id}/offers/${offerId}/mark`;
    await ownerSays(id, offerId);
    expect((await (await as(asma.email)).post(path, { status: 'OFFERED' })).status).toBe(200);
    expect(await prisma.appealOffer.findUniqueOrThrow({ where: { id: offerId } })).toMatchObject({ status: 'OFFERED', ownerSaidAt: null, donatedOn: null });
    await ownerSays(id, offerId);
    await donorSays(id);
    const undo = await (await as(asma.email)).post(path, { status: 'OFFERED' });
    expect(undo.status).toBe(409);
    expect(undo.body.error).toMatch(/already on the donor's record/);
    expect(await donationsOf(omar)).toHaveLength(1);
  });

  it('nobody confirms for someone else, and it needs the tick', async () => {
    const { id, offerId } = await offered();
    await ownerSays(id, offerId);
    // Another donor, who made no offer here.
    expect((await donorSays(id, sana.email)).status).toBe(409);
    // The owner cannot give the donor's answer.
    expect((await (await as(asma.email)).post(`/api/appeals/${id}/offers/gave`, { confirm: true })).status).toBe(409);
    // Staff do not use this door at all.
    expect((await (await as('bank@test.local')).post(`/api/appeals/${id}/offers/gave`, { confirm: true })).status).toBe(403);
    expect((await (await as(omar.email)).post(`/api/appeals/${id}/offers/gave`, {})).status).toBe(400);
    expect((await request(app).post(`/api/appeals/${id}/offers/gave`).send({ confirm: true })).status).toBe(401);
    expect(await donationsOf(omar)).toHaveLength(0);
  });

  it('records one donation however often the buttons are pressed', async () => {
    const { id, offerId } = await offered();
    await ownerSays(id, offerId);
    const donor = await as(omar.email);
    const answers = await Promise.all([1, 2, 3].map(() => donor.post(`/api/appeals/${id}/offers/gave`, { confirm: true })));
    expect(answers.filter((res) => res.status === 200)).toHaveLength(1);
    expect(await donationsOf(omar)).toHaveLength(1);
    expect(await prisma.giftVoucher.count({ where: { donorId: omar.donorId! } })).toBe(1);
  });

  it('confirms nothing on an appeal the blood bank took down', async () => {
    const { id, offerId } = await offered();
    await ownerSays(id, offerId);
    await (await as('bank@test.local')).post(`/api/appeals/${id}/remove`, { reason: 'Reported as not real' });
    expect((await donorSays(id)).status).toBe(404);
    expect(await donationsOf(omar)).toHaveLength(0);
  });
});

describe('the donation rules still hold', () => {
  it('accepts a day between the offer and today, up to two weeks back', async () => {
    const today = bankToday();
    const offer = { createdAt: new Date(addDays(today, -20).getTime() + 3600_000) };
    expect(gaveDayProblem(today, offer, today)).toBeNull();
    expect(gaveDayProblem(addDays(today, -rules.APPEAL_DONATION_MAX_DAYS_BACK), offer, today)).toBeNull();
    expect(gaveDayProblem(addDays(today, 1), offer, today)).toMatch(/future/);
    expect(gaveDayProblem(addDays(today, -rules.APPEAL_DONATION_MAX_DAYS_BACK - 1), offer, today)).toMatch(/up to 14 days/);
    expect(gaveDayProblem(addDays(today, -21), offer, today)).toMatch(/before the donor offered/);

    const { id, offerId } = await offered();
    expect((await ownerSays(id, offerId, { donatedOn: day(1) })).status).toBe(400);
    expect((await ownerSays(id, offerId, { donatedOn: day(-1) })).body.error).toMatch(/before the donor offered/);
    expect((await ownerSays(id, offerId, { donatedOn: '2026-02-30' })).status).toBe(400);
    expect((await donorSays(id, omar.email, { donatedOn: day(1) })).status).toBe(422);
  });

  it('does not record a donation the twelve-week rule forbids, and tells only the donor why', async () => {
    const { id, offerId } = await offered();
    // Between offering and giving, the blood bank recorded a donation for Omar.
    await prisma.donor.update({ where: { id: omar.donorId! }, data: { lastDonationAt: addDays(bankToday(), -3) } });
    await ownerSays(id, offerId);
    const res = await donorSays(id);
    expect(res.status).toBe(200);
    expect(res.body.viewer.offer.gave.state).toBe('NOT_RECORDED');
    expect(res.body.viewer.offer.gave.problem).toMatch(/Too soon after the last donation/);
    expect(await donationsOf(omar)).toHaveLength(0);
    // The owner learns that it is not on the record, and not the reason.
    const owner = await see(id, asma.email);
    expect(owner.viewer.offers[0].gave).toBe('NOT_RECORDED');
    expect(JSON.stringify(owner)).not.toMatch(/Too soon|last donation/);
    // And a donor in that position cannot start the claim either.
    const other = await offered({ hospitalName: 'Mayo Hospital' }, bina);
    await prisma.donor.update({ where: { id: bina.donorId! }, data: { lastDonationAt: addDays(bankToday(), -3) } });
    expect((await donorSays(other.id, bina.email)).status).toBe(422);
  });

  it('uses the record the blood bank already made for that day, without a second gift', async () => {
    const { id, offerId } = await offered();
    const staff = await prisma.donation.create({ data: { donorId: omar.donorId!, donatedAt: bankToday(), volumeMl: 450, location: 'PCBB Lahore' } });
    await prisma.donor.update({ where: { id: omar.donorId! }, data: { lastDonationAt: bankToday() } });
    await ownerSays(id, offerId);
    const res = await donorSays(id);
    expect(res.body.viewer.offer.gave).toMatchObject({ state: 'RECORDED', gift: false });
    const all = await donationsOf(omar);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ id: staff.id, appealOfferId: offerId });
  });

  it('gives no gift for a donation confirmed long afterwards', async () => {
    const { id, offerId } = await offered();
    await prisma.appealOffer.update({ where: { id: offerId }, data: { createdAt: addDays(new Date(), -12) } });
    await ownerSays(id, offerId, { donatedOn: day(-10) });
    const res = await donorSays(id);
    expect(res.body.viewer.offer.gave).toMatchObject({ state: 'RECORDED', gift: false, on: day(-10) });
  });
});

describe('finding what waits for an answer', () => {
  it('counts it for the donor and for the owner, and lists it under "mine"', async () => {
    const one = await offered();
    await ownerSays(one.id, one.offerId);
    const two = await offered({ hospitalName: 'Mayo Hospital' }, bina);
    await donorSays(two.id, bina.email);

    const donor = await as(omar.email);
    expect((await donor.get('/api/appeals/summary')).body.forYou.toConfirm).toBe(1);
    expect((await donor.get('/api/appeals/mine')).body.offers[0]).toMatchObject({ status: 'DONATED', gave: 'WAITING_FOR_DONOR' });
    expect((await (await as(asma.email)).get('/api/appeals/summary')).body.mine.toConfirm).toBe(1);

    await donorSays(one.id);
    await ownerSays(two.id, two.offerId);
    expect((await donor.get('/api/appeals/summary')).body.forYou.toConfirm).toBe(0);
    expect((await (await as(asma.email)).get('/api/appeals/summary')).body.mine.toConfirm).toBe(0);
  });

  it('shows the public nothing about who gave', async () => {
    const { id, offerId } = await offered();
    await ownerSays(id, offerId);
    await donorSays(id);
    const res = await request(app).get(`/api/appeals/${id}`).set('X-Forwarded-For', freshAddress());
    expect(res.body.viewer).toBeNull();
    expect(JSON.stringify(res.body)).not.toMatch(/Omar|gave|donatedOn/);
    expect(res.body.unitsDonated).toBe(1);
  });
});
