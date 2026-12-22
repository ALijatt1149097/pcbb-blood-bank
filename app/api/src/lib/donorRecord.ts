// Turns donor rows from the database (where the sensitive columns are
// encrypted) into what the API sends out, and back.
//
// Two shapes go out:
//   summary  for lists. The CNIC is masked and there is no phone, address,
//            father's name or date of birth. A list never needs them.
//   detail   for one person. The full values, and only for roles that need
//            them. Every such view is written to the audit log by the route.
import type { BloodUnit, Donation, Donor } from '@prisma/client';
import type { Citizen } from './nadra.js';
import { cnicFingerprint, decrypt, encrypt, maskCnic, maskPhone } from './pii.js';
import { eligibility, nextEligibleDate } from './rules.js';
import { bagNumberOf } from './stock.js';

/** The encrypted columns for a new donor row. */
export function sealDonorIdentity(citizen: Citizen, phone: string) {
  return {
    cnicHash: cnicFingerprint(citizen.cnic),
    cnicEnc: encrypt(citizen.cnic, 'donor.cnic'),
    fatherNameEnc: encrypt(citizen.fatherName, 'donor.fatherName'),
    dateOfBirthEnc: encrypt(citizen.dateOfBirth, 'donor.dateOfBirth'),
    phoneEnc: encrypt(phone, 'donor.phone'),
    addressEnc: encrypt(citizen.address, 'donor.address'),
  };
}

/** Everything needed to create a donor row from an ID service record. */
export function newDonorData(citizen: Citizen, phone: string, bloodGroup: string | null, verified = true) {
  return {
    ...sealDonorIdentity(citizen, phone),
    fullName: citizen.fullName,
    gender: citizen.gender,
    city: citizen.city,
    bloodGroup,
    nadraVerified: verified,
    // A person the ID service did not confirm: keep the issue date they
    // typed, because it is asked again to get back into the account.
    ...(verified || !citizen.cnicIssueDate
      ? {}
      : { cnicIssueDateEnc: encrypt(citizen.cnicIssueDate, 'donor.cnicIssueDate') }),
  };
}

const day = (date: Date | null): string | null => (date ? date.toISOString().slice(0, 10) : null);

export function donorSummary(row: Donor) {
  return {
    id: row.id,
    fullName: row.fullName,
    gender: row.gender,
    bloodGroup: row.bloodGroup,
    cnic: maskCnic(decrypt(row.cnicEnc, 'donor.cnic')),
    city: row.city,
    nadraVerified: row.nadraVerified,
    lastDonationAt: day(row.lastDonationAt),
    hasAccount: row.userId !== null,
    createdAt: row.createdAt,
  };
}

/** One person's record. `full` is false for roles that only need the masked values. */
export function donorDetail(row: Donor, full: boolean) {
  const cnic = decrypt(row.cnicEnc, 'donor.cnic');
  const phone = decrypt(row.phoneEnc, 'donor.phone');
  const dateOfBirth = decrypt(row.dateOfBirthEnc, 'donor.dateOfBirth');
  return {
    ...donorSummary(row),
    cnic: full ? cnic : maskCnic(cnic),
    phone: full ? phone : maskPhone(phone),
    fatherName: full ? decrypt(row.fatherNameEnc, 'donor.fatherName') : null,
    dateOfBirth: full ? dateOfBirth : null,
    address: full ? decrypt(row.addressEnc, 'donor.address') : null,
    nextEligibleOn: day(nextEligibleDate(row.lastDonationAt)),
    eligibility: eligibility(dateOfBirth, row.lastDonationAt),
  };
}

export const dateOfBirthOf = (row: Donor): string => decrypt(row.dateOfBirthEnc, 'donor.dateOfBirth');

type DonationRow = Donation & { recordedBy?: { fullName: string } | null; unit?: Pick<BloodUnit, 'id' | 'status'> | null };

export function donationView(row: DonationRow) {
  return {
    id: row.id,
    // The number on the blood bag, for example PCBB-2026-000042. A donation
    // given at a hospital for a public appeal has no PCBB bag, so no number.
    bagNumber: row.appealOfferId ? null : bagNumberOf(row),
    forAppeal: Boolean(row.appealOfferId),
    donatedAt: day(row.donatedAt),
    volumeMl: row.volumeMl,
    hemoglobin: row.hemoglobin,
    location: row.location,
    notes: row.notes,
    recordedBy: row.recordedBy?.fullName ?? null,
  };
}

/**
 * The same, plus where the bag is now, for staff. This is what lets the
 * blood bank follow a bag from the donor to the hospital and back again.
 */
export function donationWithUnit(row: DonationRow) {
  return { ...donationView(row), unit: row.unit ? { id: row.unit.id, status: row.unit.status } : null };
}
