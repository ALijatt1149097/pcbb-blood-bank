// Generates data/citizens.json: made-up citizens for the simulated ID service.
// Nothing here is real. Names are picked from short lists and numbers come from
// a seeded random generator, so every run produces the same file.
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

  citizens.push({
    cnic,
    fullName: `${pick(gender === 'M' ? maleNames : femaleNames)} ${family}`,
    fatherName: `${pick(maleNames)} ${family}`,
    gender,
    dateOfBirth: `${year}-${month}-${day}`,
    city: home.city,
    address: `House ${1 + Math.floor(random() * 400)}, Street ${1 + Math.floor(random() * 40)}, ${pick(areas)}, ${home.city}`,
  });
}

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'citizens.json');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(citizens, null, 2) + '\n');
console.log(`Wrote ${citizens.length} fake citizens to ${out}`);
