// Simulated national ID service.
// PCBB calls this the way a real system would call a government ID service.
// There are two questions it can answer:
//
//   GET  /citizens/:cnic   "Who holds this CNIC?"  Used by blood bank staff,
//                          who have the person and their card in front of them.
//   POST /verify           "Do these card details belong together?"  Used when
//                          a member of the public creates their own account.
//                          The caller must already know the date of birth and
//                          the card's issue date, so the service never hands
//                          out details to someone who only knows a number.
import express from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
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

const CNIC_PATTERN = /^\d{5}-\d{7}-\d$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// Compares two secrets without leaking, through timing, how many leading
// characters matched. Hashing first gives both sides the same length.
const digest = (text) => createHash('sha256').update(String(text)).digest();
const sameSecret = (a, b) => timingSafeEqual(digest(a), digest(b));

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '10kb' }));

app.get('/health', (_req, res) => res.json({ status: 'ok', records: citizens.size }));

// Every other route needs the shared API key, sent in the x-api-key header.
app.use((req, res, next) => {
  if (!sameSecret(req.get('x-api-key') ?? '', API_KEY)) return res.status(401).json({ error: 'Invalid API key' });
  next();
});

app.get('/citizens/:cnic', (req, res) => {
  const { cnic } = req.params;
  if (!CNIC_PATTERN.test(cnic)) {
    return res.status(400).json({ error: 'CNIC must look like 12345-1234567-1' });
  }
  const citizen = citizens.get(cnic);
  if (!citizen) return res.status(404).json({ error: 'No citizen found with this CNIC' });
  res.json(citizen);
});

// Answers { verified: true, citizen } only when the CNIC exists, the date of
// birth and the card issue date both match, and the record is ACTIVE.
// Otherwise { verified: false, reason }. The reason is for PCBB's own audit
// log. PCBB shows the public one general message, whatever the reason was.
app.post('/verify', (req, res) => {
  const { cnic, dateOfBirth, cnicIssueDate } = req.body ?? {};
  if (
    typeof cnic !== 'string' || !CNIC_PATTERN.test(cnic) ||
    typeof dateOfBirth !== 'string' || !DATE_PATTERN.test(dateOfBirth) ||
    typeof cnicIssueDate !== 'string' || !DATE_PATTERN.test(cnicIssueDate)
  ) {
    return res.status(400).json({ error: 'Send cnic (12345-1234567-1), dateOfBirth and cnicIssueDate (YYYY-MM-DD)' });
  }
  const citizen = citizens.get(cnic);
  if (!citizen) return res.json({ verified: false, reason: 'NO_RECORD' });
  // Check both dates every time, so the answer takes the same time whichever one is wrong.
  const birthMatches = sameSecret(dateOfBirth, citizen.dateOfBirth);
  const issueMatches = sameSecret(cnicIssueDate, citizen.cnicIssueDate);
  if (!birthMatches || !issueMatches) return res.json({ verified: false, reason: 'MISMATCH' });
  if (citizen.status !== 'ACTIVE') return res.json({ verified: false, reason: 'NOT_ACTIVE' });
  res.json({ verified: true, citizen });
});

app.listen(PORT, () => console.log(`fake-nadra listening on port ${PORT} with ${citizens.size} records`));
