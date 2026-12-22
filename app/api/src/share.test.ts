// Tests for the share card, the link preview and the blood bank's "checked"
// tick: that the picture is a real PNG, that neither it nor the preview can
// hold a name or a phone number, that an appeal taken down is gone here
// too, and who may give the tick. They need a throwaway PostgreSQL database
// in DATABASE_URL.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';

const { createApp } = await import('./app.js');
const { prisma } = await import('./lib/prisma.js');
const { appealInclude, publicAppeal } = await import('./lib/appeals.js');
const { cardSvg, cardWords } = await import('./lib/shareCard.js');
const { emptyAppeals, emptyDatabase } = await import('./test-support/db.js');
const { makeAppeal, makePerson } = await import('./test-support/appeals.js');
const { freshAddress, makeStaff, sessions } = await import('./test-support/supply.js');
const app = createApp();
const signIn = sessions(app);

const get = (path: string) => request(app).get(path).set('X-Forwarded-For', freshAddress());
const as = async (email: string) => {
  const agent = await signIn(email);
  return { post: (path: string) => agent.post(path).set('X-Forwarded-For', freshAddress()).send({}) };
};
const shown = async (id: string) => publicAppeal((await prisma.appeal.findUniqueOrThrow({ where: { id }, include: appealInclude }))!);


let asma: Awaited<ReturnType<typeof makePerson>>;

beforeAll(async () => {
  await emptyDatabase();
  await makeStaff();
  asma = await makePerson('Asma Poster', { group: 'A+' });
});
beforeEach(emptyAppeals);
afterAll(async () => {
  await emptyDatabase();
  await prisma.$disconnect();
});

describe('the share card', () => {
  it('is a PNG picture of 1200 by 630 that anyone can fetch and a cache may keep', async () => {
    const appeal = await makeAppeal(asma.userId, { group: 'AB-', urgency: 'EMERGENCY' });
    const res = await get(`/api/share/appeals/${appeal.id}/card.png`).buffer(true).parse((r, done) => {
      const chunks: Buffer[] = [];
      r.on('data', (chunk: Buffer) => chunks.push(chunk));
      r.on('end', () => done(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['cache-control']).toBe('public, max-age=300');
    const png = res.body as Buffer;
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    // Width and height are written at fixed places at the start of every PNG.
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  });

  it('says what the public page says, and never the contact person or the phone number', async () => {
    const appeal = await makeAppeal(asma.userId, { group: 'B+', units: 3, hospitalName: 'Jinnah Hospital', city: 'Lahore', contactName: 'Zara Secret', phone: '0321-7654321' });
    const words = cardWords(await shown(appeal.id));
    expect(words.headline).toBe('B+ blood needed');
    expect(words.amount).toBe('3 bags of B+');
    expect(words.place).toBe('Jinnah Hospital, Lahore');
    expect(words.trust).toEqual(['Posted by an ID-verified person']);
    const everything = JSON.stringify(words);
    for (const secret of ['Zara', '0321', '7654321', asma.name, 'Asma']) expect(everything).not.toContain(secret);
  });

  it('draws letters as shapes, so nothing a person typed can act as SVG code', async () => {
    const appeal = await makeAppeal(asma.userId, { hospitalName: '<script>alert(1)</script> & "Sons"' });
    const svg = cardSvg(await shown(appeal.id));
    expect(svg).not.toContain('<text');
    expect(svg).not.toContain('script');
    expect(svg).not.toContain('alert');
  });

  it('is gone for an appeal that was taken down, and for one that never existed', async () => {
    const removed = await makeAppeal(asma.userId, { status: 'REMOVED' });
    expect((await get(`/api/share/appeals/${removed.id}/card.png`)).status).toBe(404);
    expect((await get(`/api/share/appeals/${removed.id}`)).status).toBe(404);
    expect((await get('/api/share/appeals/cm0000000000000000000000/card.png')).status).toBe(404);
    expect((await get('/api/share/appeals/..%2F..%2Fetc/card.png')).status).toBe(404);
  });

  it('says so when the appeal has ended, instead of asking for blood', async () => {
    const done = await makeAppeal(asma.userId, { status: 'FULFILLED' });
    expect(cardWords(await shown(done.id)).headline).toBe('The blood was found');
    expect((await get(`/api/share/appeals/${done.id}/card.png`)).status).toBe(200);
  });
});

describe('the link preview page', () => {
  it('names the title, the picture and the real page, and sends the browser on', async () => {
    const appeal = await makeAppeal(asma.userId, { group: 'O-', units: 1, urgency: 'URGENT', contactName: 'Zara Secret', phone: '0321-7654321' });
    const res = await get(`/api/share/appeals/${appeal.id}`).set('Host', 'pcbb.example').set('X-Forwarded-Proto', 'https');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.text).toContain('<meta property="og:title" content="O- blood needed: 1 bag of O- at Jinnah Hospital, Lahore">');
    expect(res.text).toContain(`<meta property="og:image" content="https://pcbb.example/api/share/appeals/${appeal.id}/card.png">`);
    expect(res.text).toContain(`<meta http-equiv="refresh" content="0; url=https://pcbb.example/appeals/${appeal.id}">`);
    expect(res.text).toContain('demo system');
    expect(res.text).not.toContain('<script');
    for (const secret of ['Zara', '0321', 'Asma']) expect(res.text).not.toContain(secret);
  });

  it('escapes what a person typed as the hospital name', async () => {
    const appeal = await makeAppeal(asma.userId, { hospitalName: '"><img src=x onerror=alert(1)>' });
    const res = await get(`/api/share/appeals/${appeal.id}`);
    expect(res.text).not.toContain('<img');
    expect(res.text).toContain('&quot;&gt;&lt;img');
  });

  it('refuses a Host header that is not a plain host name', async () => {
    const appeal = await makeAppeal(asma.userId);
    const res = await get(`/api/share/appeals/${appeal.id}`).set('Host', 'evil.example/"><x');
    expect(res.status).toBe(400);
  });
});

describe('checked by the blood bank', () => {
  it('is given by blood bank staff, shows on the public appeal and on the card, and can be taken back', async () => {
    const appeal = await makeAppeal(asma.userId);
    expect((await get(`/api/appeals/${appeal.id}`)).body.checkedByBank).toBe(false);

    const bank = await as('bank@test.local');
    expect((await bank.post(`/api/appeals/${appeal.id}/check`)).body).toEqual({ checkedByBank: true });
    // A second click changes nothing.
    expect((await bank.post(`/api/appeals/${appeal.id}/check`)).status).toBe(200);
    expect(await prisma.appealCheck.count()).toBe(1);

    const seen = (await get(`/api/appeals/${appeal.id}`)).body;
    expect(seen.checkedByBank).toBe(true);
    // The public learns that it was checked, never by whom.
    expect(JSON.stringify(seen)).not.toContain('checkedById');
    expect(cardWords(await shown(appeal.id)).trust).toEqual(['Posted by an ID-verified person', 'Checked by the blood bank']);
    expect((await get('/api/appeals')).body.items[0].checkedByBank).toBe(true);

    expect((await bank.post(`/api/appeals/${appeal.id}/uncheck`)).body).toEqual({ checkedByBank: false });
    expect((await get(`/api/appeals/${appeal.id}`)).body.checkedByBank).toBe(false);
    const log = await prisma.auditLog.findMany({ where: { entity: 'Appeal', entityId: appeal.id }, orderBy: { createdAt: 'asc' } });
    expect(log.map((entry) => entry.action)).toEqual(['CHECK', 'UNCHECK']);
  });

  it('cannot be given by the person who posted, a hospital, or a visitor', async () => {
    const appeal = await makeAppeal(asma.userId);
    expect((await request(app).post(`/api/appeals/${appeal.id}/check`).set('X-Forwarded-For', freshAddress())).status).toBe(401);
    expect((await (await as(asma.email)).post(`/api/appeals/${appeal.id}/check`)).status).toBe(403);
    expect((await (await as('ward-a@test.local')).post(`/api/appeals/${appeal.id}/check`)).status).toBe(403);
    expect(await prisma.appealCheck.count()).toBe(0);
  });

  it('cannot be given to an appeal that has ended', async () => {
    const closed = await makeAppeal(asma.userId, { status: 'CLOSED' });
    expect((await (await as('bank@test.local')).post(`/api/appeals/${closed.id}/check`)).status).toBe(409);
  });
});
