// Sharing an appeal, and the blood bank's "checked" tick.
//
//   GET  /api/share/appeals/:id/card.png   the picture of the appeal (public)
//   GET  /api/share/appeals/:id            a tiny page for link previews (public),
//                                          reached as /s/<id> on the website
//   POST /api/appeals/:id/check            blood bank: "we checked this appeal"
//   POST /api/appeals/:id/uncheck          blood bank: take the tick back
//
// Why a separate tiny page? The website is one page that fills itself in
// with JavaScript. WhatsApp does not run JavaScript when it makes a link
// preview, so it would see an empty page. The short link /s/<id> answers
// with plain HTML that names the title, the text and the picture, and sends
// a person's browser straight on to the real page.
//
// Both public answers are built from publicAppeal() only, so they can never
// hold more than the public page does. An appeal that was taken down, or
// never existed, answers 404 here exactly as it does there.
import { Router, type Request } from 'express';
import { prisma } from '../lib/prisma.js';
import { appealInclude, publicAppeal } from '../lib/appeals.js';
import { audit } from '../lib/audit.js';
import { handle, limiter, Refusal } from '../lib/http.js';
import { CARD_HEIGHT, CARD_WIDTH, cardPng, cardWords } from '../lib/shareCard.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const shareRouter = Router();
export const appealChecksRouter = Router();

const NOT_FOUND = 'Appeal not found';
const shareLimiter = limiter(120, 1, 'Too many requests. Try again in a minute');
// How long WhatsApp, a browser or a cache in between may keep an answer.
const KEEP_SECONDS = 300;

async function publicRow(id: string | undefined) {
  // Ids are short and plain. Anything else cannot be one, and is not looked up.
  const row = id && /^[a-z0-9]{10,40}$/.test(id) ? await prisma.appeal.findUnique({ where: { id }, include: appealInclude }) : null;
  if (!row || row.status === 'REMOVED') throw new Refusal(404, NOT_FOUND);
  return publicAppeal(row);
}

shareRouter.get('/appeals/:id/card.png', shareLimiter, handle(async (req, res) => {
  const png = cardPng(await publicRow(req.params.id));
  res.set({ 'Content-Type': 'image/png', 'Cache-Control': `public, max-age=${KEEP_SECONDS}`, 'Cross-Origin-Resource-Policy': 'cross-origin' });
  res.send(png);
}));

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

/** The address the visitor used, for the absolute links a preview needs. Null when the Host header is not a plain host name. */
function siteOf(req: Request): string | null {
  const host = req.get('host') ?? '';
  return /^[a-z0-9.-]+(:\d{1,5})?$/i.test(host) ? `${req.protocol}://${host}` : null;
}

shareRouter.get('/appeals/:id', shareLimiter, handle(async (req, res) => {
  const site = siteOf(req);
  if (!site) throw new Refusal(400, 'Bad request');
  const appeal = await publicRow(req.params.id);
  const words = cardWords(appeal);
  const page = `${site}/appeals/${appeal.id}`;
  const title = escapeHtml(words.open ? `${words.headline}: ${words.amount} at ${words.place}` : words.headline);
  const text = escapeHtml(`${words.when}. ${words.trust.join('. ')}. PCBB is a demo system for a university project.`);
  res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': `public, max-age=${KEEP_SECONDS}` });
  res.send(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title}</title>
<meta name="robots" content="noindex">
<meta name="description" content="${text}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Pakistan Central Blood Bank (demo)">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${text}">
<meta property="og:url" content="${page}">
<meta property="og:image" content="${site}/api/share/appeals/${appeal.id}/card.png">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="${CARD_WIDTH}">
<meta property="og:image:height" content="${CARD_HEIGHT}">
<meta name="twitter:card" content="summary_large_image">
<meta http-equiv="refresh" content="0; url=${page}">
</head>
<body>
<p><a href="${page}">${title}</a></p>
</body>
</html>
`);
}));

// ------------------------------------------------ Checked by the blood bank

const bankOnly = requireRole('SUPER_ADMIN', 'BANK_STAFF');

async function openAppeal(id: string | undefined) {
  const row = id ? await prisma.appeal.findUnique({ where: { id }, include: { check: true } }) : null;
  if (!row) throw new Refusal(404, NOT_FOUND);
  return row;
}

appealChecksRouter.post('/:id/check', requireAuth, bankOnly, handle(async (req, res) => {
  const row = await openAppeal(req.params.id);
  if (row.status !== 'OPEN') throw new Refusal(409, 'Only an appeal that is open can be marked as checked');
  if (!row.check) {
    await prisma.appealCheck.create({ data: { appealId: row.id, checkedById: req.user!.id } });
    await audit(req, 'CHECK', 'Appeal', row.id);
  }
  res.json({ checkedByBank: true });
}));

appealChecksRouter.post('/:id/uncheck', requireAuth, bankOnly, handle(async (req, res) => {
  const row = await openAppeal(req.params.id);
  if (row.check) {
    await prisma.appealCheck.delete({ where: { appealId: row.id } });
    await audit(req, 'UNCHECK', 'Appeal', row.id);
  }
  res.json({ checkedByBank: false });
}));
