// Builds the Express application: security headers, JSON parsing, routes and
// error handling. Kept separate from server.ts so tests can use it directly.
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { authRouter } from './routes/auth.js';
import { donorsRouter } from './routes/donors.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // we sit behind Nginx, which passes the real client address

  app.use(helmet());
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.use('/api/auth', authRouter);
  app.use('/api/donors', donorsRouter);

  app.use((_req, res) => res.status(404).json({ error: 'Not found' }));

  // Last stop for unexpected errors: log the detail, tell the client little.
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error(error);
    res.status(500).json({ error: 'Something went wrong on the server' });
  });

  return app;
}
