// Generates the simulated national ID database: data/citizens.json (read by
// the service) and data/citizens.csv (the same rows, to open in Excel).
// Nothing here is real. Names are picked from short lists and numbers come from
// a seeded random generator, so every run produces the same files.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const COUNT = Number(process.env.CITIZEN_COUNT ?? 500);

// Small seeded random generator (mulberry32) so the output is repeatable.
let state = 20261221;
function random() {
  state |= 0;
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (list) => list[Math.floor(random() * list.length)];

// A second, separate generator for the card details (issue date, status).
// Keeping it apart means the CNICs and names above never change when a new
// column is added here.
let cardState = 20261222;
function cardRandom() {
  cardState |= 0;
  cardState = (cardState + 0x6d2b79f5) | 0;
  let t = Math.imul(cardState ^ (cardState >>> 15), 1 | cardState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// Cards are issued on or after the 18th birthday and are valid for 10 years.
// Dates are worked out from this fixed day, so the files do not change from
// one run to the next.
const DAY = 24 * 3600 * 1000;
const REFERENCE_DAY = Date.UTC(2026, 11, 1);
const isoDate = (ms) => new Date(ms).toISOString().slice(0, 10);
const addYears = (ms, years) => {
  const d = new Date(ms);
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d.getTime();
};
function cardDetails(dateOfBirth) {
  const earliest = Math.max(addYears(Date.parse(dateOfBirth), 18), addYears(REFERENCE_DAY, -10) + 31 * DAY);
  const latest = REFERENCE_DAY - 31 * DAY;
  const issued = earliest + Math.floor(cardRandom() * ((latest - earliest) / DAY + 1)) * DAY;
  // Most people are ACTIVE. A few are BLOCKED (card cancelled) or DECEASED,
  // so PCBB can show that it refuses those too.
  const roll = cardRandom();
  const status = roll < 0.03 ? 'BLOCKED' : roll < 0.05 ? 'DECEASED' : 'ACTIVE';
  return { cnicIssueDate: isoDate(issued), cnicExpiryDate: isoDate(addYears(issued, 10)), status };
}
const digits = (n) => Array.from({ length: n }, () => Math.floor(random() * 10)).join('');

const maleNames = ['Ahmed', 'Bilal', 'Usman', 'Hamza', 'Imran', 'Kamran', 'Faisal', 'Zubair', 'Saad', 'Tariq', 'Waqas', 'Noman', 'Adnan', 'Junaid', 'Shahid', 'Rizwan', 'Asad', 'Danish', 'Farhan', 'Haris'];
const femaleNames = ['Ayesha', 'Fatima', 'Maryam', 'Sana', 'Hira', 'Zainab', 'Amna', 'Sadia', 'Nimra', 'Iqra', 'Rabia', 'Mahnoor', 'Kiran', 'Saba', 'Noor', 'Anum', 'Bushra', 'Farah', 'Javeria', 'Laiba'];
const familyNames = ['Khan', 'Malik', 'Butt', 'Sheikh', 'Chaudhry', 'Qureshi', 'Siddiqui', 'Raza', 'Hussain', 'Iqbal', 'Awan', 'Mirza', 'Baig', 'Javed', 'Aslam', 'Farooq', 'Nawaz', 'Abbasi', 'Rana', 'Gill'];
const cities = [
  { city: 'Lahore', prefix: '35202' },
  { city: 'Karachi', prefix: '42101' },
  { city: 'Islamabad', prefix: '61101' },
  { city: 'Rawalpindi', prefix: '37405' },
  { city: 'Faisalabad', prefix: '33100' },
  { city: 'Multan', prefix: '36302' },
  { city: 'Peshawar', prefix: '17301' },
  { city: 'Quetta', prefix: '54400' },
];
const areas = ['Model Town', 'Gulberg', 'Saddar', 'Johar Town', 'Satellite Town', 'Cantt', 'Civil Lines', 'Shah Faisal Colony'];

const used = new Set();
const citizens = [];
while (citizens.length < COUNT) {
  const gender = random() < 0.5 ? 'M' : 'F';
  const home = pick(cities);
  // In the real format the last digit is odd for men and even for women.
  const last = gender === 'M' ? pick([1, 3, 5, 7, 9]) : pick([0, 2, 4, 6, 8]);
  const cnic = `${home.prefix}-${digits(7)}-${last}`;
  if (used.has(cnic)) continue;
  used.add(cnic);

  const family = pick(familyNames);
  const year = 1960 + Math.floor(random() * 46); // born 1960 to 2005
  const month = String(1 + Math.floor(random() * 12)).padStart(2, '0');
  const day = String(1 + Math.floor(random() * 28)).padStart(2, '0');

  const dateOfBirth = `${year}-${month}-${day}`;
  // The order of the picks below must stay as it is: each one takes the next
  // number from the generator, so reordering them would change every record.
  const fullName = `${pick(gender === 'M' ? maleNames : femaleNames)} ${family}`;
  const fatherName = `${pick(maleNames)} ${family}`;
  const address = `House ${1 + Math.floor(random() * 400)}, Street ${1 + Math.floor(random() * 40)}, ${pick(areas)}, ${home.city}`;

  citizens.push({
    cnic,
    fullName,
    fatherName,
    gender,
    dateOfBirth,
    ...cardDetails(dateOfBirth),
    city: home.city,
    address,
  });
}

const dataDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
mkdirSync(dataDir, { recursive: true });
writeFileSync(join(dataDir, 'citizens.json'), JSON.stringify(citizens, null, 2) + '\n');

// The same rows as a spreadsheet-friendly CSV file. A value that contains a
// comma or a quote is wrapped in quotes, as the CSV format requires.
const columns = Object.keys(citizens[0]);
const cell = (value) => (/[",\n]/.test(value) ? `"${String(value).replaceAll('"', '""')}"` : String(value));
const csv = [columns.join(','), ...citizens.map((c) => columns.map((name) => cell(c[name])).join(','))];
writeFileSync(join(dataDir, 'citizens.csv'), csv.join('\n') + '\n');

console.log(`Wrote ${citizens.length} fake citizens to ${dataDir} (citizens.json and citizens.csv)`);
