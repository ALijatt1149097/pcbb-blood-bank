// Builds the Express application: security headers, JSON parsing, routes and
// error handling. Kept separate from server.ts so tests can use it directly.
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { config } from './config.js';
import { accountRouter } from './routes/account.js';
import { appealsRouter } from './routes/appeals.js';
import { authRouter } from './routes/auth.js';
import { communityRouter, invitesRouter, leaderboardRouter } from './routes/community.js';
import { donorsRouter } from './routes/donors.js';
import { drivesRouter } from './routes/drives.js';
import { forecastRouter } from './routes/forecast.js';
import { mapRouter } from './routes/map.js';
import { publicRouter } from './routes/public.js';
import { requestsRouter } from './routes/requests.js';
import { stockRouter } from './routes/stock.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // We sit behind one or more reverse proxies that pass on the visitor's real
  // address. See TRUST_PROXY_HOPS in config.ts.
  app.set('trust proxy', config.trustProxyHops);

  app.use(helmet());
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  // Open to everyone, signed in or not: totals for the home page.
  app.use('/api/public', publicRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/account', accountRouter);
  app.use('/api/donors', donorsRouter);
  app.use('/api/stock', stockRouter);
  app.use('/api/requests', requestsRouter);
  // Blood drives and the map have a part anyone may read, and say so route by route.
  app.use('/api/drives', drivesRouter);
  app.use('/api/map', mapRouter);
  app.use('/api/forecast', forecastRouter);
  // The public board of appeals for donors. Reading it needs no account; each route says who may do more.
  app.use('/api/appeals', appealsRouter);
  // Invites, the university leaderboard and "reached a hospital" updates.
  app.use('/api/community', communityRouter);
  app.use('/api/invites', invitesRouter);
  app.use('/api/leaderboard', leaderboardRouter);

  app.use((_req, res) => res.status(404).json({ error: 'Not found' }));

  // Last stop for unexpected errors: log the detail, tell the client little.
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error(error);
    res.status(500).json({ error: 'Something went wrong on the server' });
  });

  return app;
}
