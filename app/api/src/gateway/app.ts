// The payment gateway, SIMULATED. It stands in for a company such as a bank
// or JazzCash. It is a separate program with its own container: PCBB talks to
// it over the network and trusts nothing but its signed messages, exactly as
// it would with a real company.
//
//   POST /sessions      PCBB asks for a payment page (needs the API key)
//   GET  /pay/<id>      the page where the card is typed
//   POST /pay/<id>      the card arrives, is judged, and PCBB is told
//
// Only the two published test cards are accepted. Any other number is refused
// before anything is done with it, so that nobody can type in a real card by
// mistake and have it used. No card number is ever stored or logged.
//
// Open payments are kept in memory. A restart forgets them, and the hospital
// simply presses "Pay" again.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { TEST_CARDS } from './cards.js';
import { signatureFor } from '../lib/payments-signature.js';

export interface GatewaySettings {
  apiKey: string;
  webhookSecret: string;
  /** Where PCBB listens for the outcome. */
  webhookUrl: string;
  /** The address under which visitors see this gateway, on the PCBB site itself. */
  publicPath: string;
  /** How long to wait between tries when PCBB does not answer, in milliseconds. */
  retryDelays?: number[];
}

const SESSION_MINUTES = 30;
const MAX_SESSIONS = 5000;

interface Session {
  reference: string;
  amountRupees: number;
  description: string;
  expiresAt: number;
  /** True from the moment a card was judged: one page, one outcome. */
  used: boolean;
}

const orderSchema = z.object({
  reference: z.string().regex(/^[a-z0-9]{10,40}$/),
  amountRupees: z.number().int().positive().max(10_000_000),
  description: z.string().min(1).max(120),
});

const escape = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const rupees = (amount: number): string => `Rs ${amount.toLocaleString('en-US')}`;

function page(title: string, content: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title><style>
*{box-sizing:border-box}
body{margin:0;background:#eef2f7;color:#0f172a;font:16px/1.5 system-ui,sans-serif}
main{max-width:27rem;margin:0 auto;padding:2rem 1rem}
.demo{background:#1e3a5f;color:#fff;padding:.6rem 1rem;text-align:center;font-weight:600}
.card{background:#fff;border:1px solid #cbd5e1;border-radius:.75rem;padding:1.5rem}
h1{font-size:1.25rem;margin:0}
.amount{font-size:2rem;font-weight:700;margin:.25rem 0 1.25rem}
label{display:block;font-weight:600;margin-top:1rem}
input{width:100%;min-height:2.75rem;margin-top:.25rem;padding:.5rem .75rem;font:inherit;border:1px solid #64748b;border-radius:.5rem}
.two{display:grid;grid-template-columns:1fr 1fr;gap:1rem}
button{width:100%;min-height:3rem;margin-top:1.5rem;border:0;border-radius:.5rem;background:#1e3a5f;color:#fff;font:inherit;font-weight:700;cursor:pointer}
:focus-visible{outline:3px solid #2563eb;outline-offset:2px}
.error{background:#fee2e2;color:#7f1d1d;border-radius:.5rem;padding:.75rem 1rem;margin:0 0 1rem}
.help{margin-top:1.25rem;font-size:.95rem}
code{white-space:nowrap;font-size:1rem}
a{color:#1e40af}
</style></head><body><div class="demo">Simulated payment. No real money moves.</div><main><div class="card">${content}</div></main></body></html>`;
}

function checkoutPage(session: Session, action: string, back: string, error?: string): string {
  return page('Test payment', `
<h1>${escape(session.description)}</h1><p class="amount">${rupees(session.amountRupees)}</p>
${error ? `<p class="error" role="alert">${escape(error)}</p>` : ''}
<form method="post" action="${escape(action)}" autocomplete="off">
<label for="card">Test card number</label><input id="card" name="card" inputmode="numeric" maxlength="23" required>
<div class="two"><div><label for="expiry">Expiry (MM/YY)</label><input id="expiry" name="expiry" maxlength="5" required></div>
<div><label for="cvc">Security code</label><input id="cvc" name="cvc" inputmode="numeric" maxlength="4" required></div></div>
<button type="submit">Pay ${rupees(session.amountRupees)}</button></form>
<div class="help"><strong>Never type a real card here.</strong> Use a test card, any future date and any 3 digits:
<br><code>4242 4242 4242 4242</code> is accepted<br><code>4000 0000 0000 0002</code> is declined</div>
<p class="help"><a href="${escape(back)}">Go back without paying</a></p>`);
}

/** What is wrong with the form, in words, or null when it can be judged. */
function cardProblem(form: { card: string; expiry: string; cvc: string }, now: Date): string | null {
  const known: string[] = Object.values(TEST_CARDS);
  if (!known.includes(form.card)) return 'Only the two test cards shown below work here.';
  const date = /^(0[1-9]|1[0-2])\/?(\d{2})$/.exec(form.expiry);
  if (!date) return 'Enter the expiry date as month and year, for example 08/30.';
  if (Date.UTC(2000 + Number(date[2]), Number(date[1]), 1) <= now.getTime()) return 'That expiry date has passed. Use any future date.';
  if (!/^\d{3,4}$/.test(form.cvc)) return 'Enter any 3 digits as the security code.';
  return null;
}

export function createGateway(settings: GatewaySettings) {
  const sessions = new Map<string, Session>();
  const app = express();
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store',
    });
    next();
  });

  app.get('/healthz', (_req, res) => void res.type('text').send('ok'));

  const keyIsGood = (given: string | undefined): boolean => {
    const a = Buffer.from(given ?? '');
    const b = Buffer.from(settings.apiKey);
    return a.length === b.length && timingSafeEqual(a, b);
  };

  app.post('/sessions', express.json({ limit: '5kb' }), (req, res) => {
    if (!keyIsGood(req.get('x-api-key'))) return void res.status(401).json({ error: 'Bad API key' });
    const order = orderSchema.safeParse(req.body);
    if (!order.success) return void res.status(400).json({ error: 'Invalid order' });
    const now = Date.now();
    for (const [id, session] of sessions) if (session.expiresAt <= now) sessions.delete(id);
    if (sessions.size >= MAX_SESSIONS) return void res.status(503).json({ error: 'Busy' });
    // 24 random bytes: the address of a payment page cannot be guessed.
    const id = `ps_${randomBytes(24).toString('hex')}`;
    sessions.set(id, { ...order.data, expiresAt: now + SESSION_MINUTES * 60_000, used: false });
    res.status(201).json({ id, checkoutPath: `${settings.publicPath}/pay/${id}` });
  });

  /** The open session in the address, or an answer that says it is gone. */
  function find(req: Request, res: Response): Session | null {
    const session = sessions.get(String(req.params.id));
    if (session && !session.used && session.expiresAt > Date.now()) return session;
    res.status(410).type('html').send(page('Payment page closed', `<h1>This payment page is closed</h1>
<p>It was already used, or it was open for too long.</p><p><a href="/payments">Back to payments</a></p>`));
    return null;
  }

  app.get('/pay/:id', (req, res) => {
    const session = find(req, res);
    if (session) res.type('html').send(checkoutPage(session, `${settings.publicPath}/pay/${req.params.id}`, '/payments'));
  });

  app.post('/pay/:id', express.urlencoded({ extended: false, limit: '2kb' }), (req, res, next) => {
    void (async () => {
      const session = find(req, res);
      if (!session) return;
      const field = (name: string): string => (typeof req.body?.[name] === 'string' ? (req.body[name] as string).replace(/[\s-]/g, '') : '');
      const form = { card: field('card'), expiry: field('expiry'), cvc: field('cvc') };
      const problem = cardProblem(form, new Date());
      if (problem) {
        // The typed number is not sent back, so it is not left on the page either.
        res.status(400).type('html').send(checkoutPage(session, `${settings.publicPath}/pay/${req.params.id}`, '/payments', problem));
        return;
      }
      session.used = true;
      await tellPcbb({
        type: form.card === TEST_CARDS.accepted ? 'payment.paid' : 'payment.failed',
        session: String(req.params.id),
        reference: session.reference,
        amountRupees: session.amountRupees,
        cardLast4: form.card.slice(-4),
      });
      res.redirect(303, `/payments/${session.reference}`);
    })().catch(next);
  });

  /** Sends the outcome to PCBB, and tries again if it does not get through. Each try is signed afresh. */
  async function tellPcbb(message: object): Promise<void> {
    const body = JSON.stringify(message);
    for (const wait of [0, ...(settings.retryDelays ?? [500, 2000])]) {
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
      try {
        const response = await fetch(settings.webhookUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-pay-signature': signatureFor(settings.webhookSecret, body) },
          body,
          signal: AbortSignal.timeout(5000),
        });
        if (response.ok) return;
        console.error(`PCBB answered a payment message with status ${response.status}`);
      } catch (error) {
        console.error('PCBB did not answer a payment message:', error instanceof Error ? error.message : error);
      }
    }
  }

  app.use((_req, res) => void res.status(404).type('text').send('Not found'));
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error(error instanceof Error ? error.message : error);
    res.status(500).type('text').send('Something went wrong');
  });
  return app;
}
