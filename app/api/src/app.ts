// Builds the Express application: security headers, JSON parsing, routes and
// error handling. Kept separate from server.ts so tests can use it directly.
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { config } from './config.js';
import { accountRouter } from './routes/account.js';
import { adminRouter } from './routes/admin.js';
import { auditRouter } from './routes/audit.js';
import { appealsRouter } from './routes/appeals.js';
import { alertsRouter } from './routes/alerts.js';
import { appointmentsRouter } from './routes/appointments.js';
import { authRouter } from './routes/auth.js';
import { cardRouter } from './routes/card.js';
import { carePlansRouter } from './routes/carePlans.js';
import { communityRouter, invitesRouter, leaderboardRouter } from './routes/community.js';
import { donorsRouter } from './routes/donors.js';
import { drivesRouter } from './routes/drives.js';
import { forecastRouter } from './routes/forecast.js';
import { mapRouter } from './routes/map.js';
import { giftsRouter } from './routes/gifts.js';
import { googleRouter } from './routes/google.js';
import { familyRouter } from './routes/family.js';
import { liveRouter } from './routes/live.js';
import { paymentsRouter, paymentWebhook } from './routes/payments.js';
import { publicRouter } from './routes/public.js';
import { appealChecksRouter, shareRouter } from './routes/share.js';
import { requestsRouter } from './routes/requests.js';
import { rewardsRouter } from './routes/rewards.js';
import { ridesRouter } from './routes/rides.js';
import { stockRouter } from './routes/stock.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // We sit behind one or more reverse proxies that pass on the visitor's real
  // address. See TRUST_PROXY_HOPS in config.ts.
  app.set('trust proxy', config.trustProxyHops);

  app.use(helmet());
  // The payment gateway's message. Its signature covers the exact bytes that
  // were sent, so it must be read before the line below turns it into an object.
  app.post('/api/payments/webhook', express.raw({ type: 'application/json', limit: '10kb' }), paymentWebhook);
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  // Open to everyone, signed in or not: totals for the home page.
  app.use('/api/public', publicRouter);
  // More exact address first: "Continue with Google" lives under /api/auth/google.
  app.use('/api/auth/google', googleRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/account', accountRouter);
  app.use('/api/donors', donorsRouter);
  // Free rides for donors, and their thank-you gifts.
  app.use('/api/rides', ridesRouter);
  app.use('/api/gifts', giftsRouter);
  app.use('/api/stock', stockRouter);
  app.use('/api/requests', requestsRouter);
  // Hospitals pay the (simulated) processing fee of a delivered request.
  app.use('/api/payments', paymentsRouter);
  // Blood drives and the map have a part anyone may read, and say so route by route.
  app.use('/api/drives', drivesRouter);
  app.use('/api/map', mapRouter);
  app.use('/api/forecast', forecastRouter);
  // The public board of appeals for donors. Reading it needs no account; each route says who may do more.
  app.use('/api/appeals', appealsRouter);
  // The picture and link preview of an appeal, and the blood bank's "checked" tick.
  app.use('/api/appeals', appealChecksRouter);
  app.use('/api/share', shareRouter);
  app.use('/api/alerts', alertsRouter);
  app.use('/api/family', familyRouter);
  app.use('/api/care-plans', carePlansRouter);
  app.use('/api/appointments', appointmentsRouter);
  app.use('/api/card', cardRouter);
  app.use('/api/rewards', rewardsRouter);
  // The admin control panel (super admin only) and the activity log (super admin and auditor).
  app.use('/api/admin', adminRouter);
  app.use('/api/audit', auditRouter);
  // Invites, the university leaderboard and "reached a hospital" updates.
  app.use('/api/community', communityRouter);
  app.use('/api/invites', invitesRouter);
  app.use('/api/leaderboard', leaderboardRouter);
  app.use('/api/live', liveRouter);

  app.use((_req, res) => res.status(404).json({ error: 'Not found' }));

  // Last stop for unexpected errors: log the detail, tell the client little.
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error(error);
    res.status(500).json({ error: 'Something went wrong on the server' });
  });

  return app;
}
