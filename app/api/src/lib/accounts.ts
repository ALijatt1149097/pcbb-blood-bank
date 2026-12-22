// Creating a person's own account, after the ID service confirmed who they
// are (or, where the site runs with open sign-up, from what they typed). Both ways in end here: the form with a password, and "Continue with
// Google". Keeping it in one place means the two can never drift apart on
// the rules that matter: one account per CNIC, the blood record found by
// the same CNIC, and a recovery code shown once.
import { Prisma } from '@prisma/client';
import { codeFingerprint, newRecoveryCode } from './credentials.js';
import { newDonorData } from './donorRecord.js';
import { Refusal } from './http.js';
import type { Citizen } from './nadra.js';
import { encrypt } from './pii.js';
import { prisma } from './prisma.js';

export type UserWithHospital = Prisma.UserGetPayload<{ include: { hospital: true } }>;

export interface NewDonorAccount {
  /** The person's record at the ID service. Their name is taken from it. */
  citizen: Citizen;
  /** False when the person typed their own details and the ID service was not asked. */
  verified: boolean;
  cnic: string;
  cnicHash: string;
  /** Becomes the login ID. */
  email: string;
  /** Null for a person who signs in with Google and chose no password. */
  passwordHash: string | null;
  phone: string;
  bloodGroup: string | null;
  /** The Google account to connect, when the person came in through Google. */
  google?: { sub: string; email: string };
}

/**
 * Creates the account and attaches (or starts) the person's blood record.
 * Returns the recovery code, which exists in readable form only here and on
 * the person's screen: the database keeps its fingerprint.
 *
 * The caller checks first whether the CNIC or email is already taken, so it
 * can say exactly what is wrong. The database enforces the same rules (the
 * columns are unique), which covers two requests arriving at the same
 * moment; that case is answered here with a 409.
 */
export async function createDonorAccount(input: NewDonorAccount): Promise<{ user: UserWithHospital; recoveryCode: string }> {
  const { citizen, verified, cnic, cnicHash, email, passwordHash, phone, bloodGroup, google } = input;
  const recoveryCode = newRecoveryCode();
  const now = new Date();
  try {
    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email,
          passwordHash,
          fullName: citizen.fullName,
          role: 'DONOR',
          cnicHash,
          cnicEnc: encrypt(cnic, 'user.cnic'),
          nadraVerifiedAt: verified ? now : null,
          passwordChangedAt: passwordHash ? now : null,
          recoveryCodeHash: codeFingerprint(recoveryCode, cnicHash),
          ...(google ? { googleSub: google.sub, googleEmail: google.email, googleLinkedAt: now } : {}),
        },
        include: { hospital: true },
      });
      // The person's blood record is found by the same CNIC. If staff
      // already made one, attach it to the new account. If not, start one.
      const donor = await tx.donor.findUnique({ where: { cnicHash } });
      if (donor) {
        await tx.donor.update({
          where: { id: donor.id },
          data: {
            userId: created.id,
            phoneEnc: encrypt(phone, 'donor.phone'),
            bloodGroup: donor.bloodGroup ?? bloodGroup ?? null,
          },
        });
      } else {
        await tx.donor.create({ data: { ...newDonorData(citizen, phone, bloodGroup, verified), userId: created.id } });
      }
      return created;
    });
    return { user, recoveryCode };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new Refusal(409, 'An account already exists for this CNIC or email');
    }
    throw error;
  }
}
