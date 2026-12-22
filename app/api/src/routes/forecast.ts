// The shortage forecast, for the people who keep the stock: which blood
// groups are low now, and which are expected to run low in the next two weeks.
import { Router } from 'express';
import { handle } from '../lib/http.js';
import { loadForecast } from '../lib/forecast.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const forecastRouter = Router();
forecastRouter.use(requireAuth);

// The same people who may look at the stock bag by bag. A hospital sees how
// much there is today (see routes/stock.ts), not the blood bank's planning.
const canRead = requireRole('SUPER_ADMIN', 'BANK_STAFF', 'LAB_TECH', 'AUDITOR');

forecastRouter.get('/', canRead, handle(async (_req, res) => {
  res.json(await loadForecast());
}));
