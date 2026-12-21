// Simulated national ID lookup service.
// PCBB calls this the way a real system would call a government ID service:
// send a CNIC, get back the citizen's basic details or "not found".
import express from 'express';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT ?? 4100);
const API_KEY = process.env.NADRA_API_KEY;
if (!API_KEY) {
  console.error('NADRA_API_KEY is not set. Refusing to start.');
  process.exit(1);
}

const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'citizens.json');
const citizens = new Map(JSON.parse(readFileSync(file, 'utf8')).map((c) => [c.cnic, c]));

const app = express();
app.disable('x-powered-by');

app.get('/health', (_req, res) => res.json({ status: 'ok', records: citizens.size }));

// Every other route needs the shared API key, sent in the x-api-key header.
app.use((req, res, next) => {
  if (req.get('x-api-key') !== API_KEY) return res.status(401).json({ error: 'Invalid API key' });
  next();
});

app.get('/citizens/:cnic', (req, res) => {
  const { cnic } = req.params;
  if (!/^\d{5}-\d{7}-\d$/.test(cnic)) {
    return res.status(400).json({ error: 'CNIC must look like 12345-1234567-1' });
  }
  const citizen = citizens.get(cnic);
  if (!citizen) return res.status(404).json({ error: 'No citizen found with this CNIC' });
  res.json(citizen);
});

app.listen(PORT, () => console.log(`fake-nadra listening on port ${PORT} with ${citizens.size} records`));
