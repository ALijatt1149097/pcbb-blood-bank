// The two keys that protect personal data in the database (see pii.ts).
// Kept apart from config.ts so the small helper programs (seed, prepare-db)
// can use them without needing every setting the web server needs.
function requiredKey(name: string): Buffer {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}. See .env.example.`);
  // A 256-bit key written as 64 hex characters: what "openssl rand -hex 32" prints.
  if (!/^[0-9a-fA-F]{64}$/.test(value)) {
    throw new Error(`${name} must be 64 hex characters. Generate one with: openssl rand -hex 32`);
  }
  return Buffer.from(value, 'hex');
}

// One key scrambles the values, the other makes the fingerprints used to
// find a CNIC. They must differ, so one leaked key does not give away both.
const encryption = requiredKey('PII_ENCRYPTION_KEY');
const index = requiredKey('PII_INDEX_KEY');
if (encryption.equals(index)) {
  throw new Error('PII_ENCRYPTION_KEY and PII_INDEX_KEY must be two different keys.');
}

export const piiKeys = { encryption, index };
