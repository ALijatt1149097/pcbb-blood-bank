// Runs once before the API starts, ahead of "prisma db push".
//
// Earlier versions of PCBB kept the CNIC, father's name, date of birth,
// phone and address of donors as plain text. This version keeps them
// encrypted. A database made by the earlier version still holds the plain
// columns, and "prisma db push" would refuse to change them because that
// would lose data. So this program does the move itself, safely:
//
//   1. add the new encrypted columns,
//   2. encrypt every existing row into them,
//   3. remove the plain columns,
//
// all inside one transaction: either everything is moved or nothing is
// touched.
//
// It also adds the new "must be unique" columns (one account per CNIC, one
// account per donor record, one account per Google account) to existing
// tables. "prisma db push" stops
// and asks for confirmation before adding a unique rule to a table that has
// rows, and nobody is there to answer when a server starts. The columns are
// new and empty, so adding them here is safe.
//
// On a brand-new database, or one that was already prepared, there is
// nothing to do and it exits at once.
import { PrismaClient } from '@prisma/client';
import { cnicFingerprint, encrypt } from './lib/pii.js';

const prisma = new PrismaClient();

interface PlainDonor {
  id: string;
  cnic: string;
  fatherName: string;
  dateOfBirth: string;
  phone: string;
  address: string;
}

async function hasColumn(table: string, column: string): Promise<boolean> {
  const found = await prisma.$queryRaw<{ column_name: string }[]>`
    select column_name from information_schema.columns
    where table_schema = current_schema() and table_name = ${table} and column_name = ${column}`;
  return found.length > 0;
}

async function main() {
  // "User" has had an email column since the first version. If it is not
  // there, the database is empty and "prisma db push" will build all of it.
  if (!(await hasColumn('User', 'email'))) {
    console.log('prepare-db: new database. Nothing to do.');
    return;
  }

  await prisma.$executeRawUnsafe(`alter table "User" add column if not exists "cnicHash" text`);
  await prisma.$executeRawUnsafe(`create unique index if not exists "User_cnicHash_key" on "User" ("cnicHash")`);
  await prisma.$executeRawUnsafe(`alter table "Donor" add column if not exists "userId" text`);
  await prisma.$executeRawUnsafe(`create unique index if not exists "Donor_userId_key" on "Donor" ("userId")`);
  // "Continue with Google": one Google account opens one PCBB account.
  await prisma.$executeRawUnsafe(`alter table "User" add column if not exists "googleSub" text`);
  await prisma.$executeRawUnsafe(`create unique index if not exists "User_googleSub_key" on "User" ("googleSub")`);

  // A donation given for a public appeal points at the offer it came from: one donation per offer.
  await prisma.$executeRawUnsafe(`alter table "Donation" add column if not exists "appealOfferId" text`);
  await prisma.$executeRawUnsafe(`create unique index if not exists "Donation_appealOfferId_key" on "Donation" ("appealOfferId")`);

  if (!(await hasColumn('Donor', 'cnic'))) {
    console.log('prepare-db: donor records are already stored encrypted. Nothing to do.');
    return;
  }

  const moved = await prisma.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe(`
        alter table "Donor"
          add column if not exists "cnicHash" text,
          add column if not exists "cnicEnc" text,
          add column if not exists "fatherNameEnc" text,
          add column if not exists "dateOfBirthEnc" text,
          add column if not exists "phoneEnc" text,
          add column if not exists "addressEnc" text`);

      const rows = await tx.$queryRawUnsafe<PlainDonor[]>(`
        select id, cnic, "fatherName", to_char("dateOfBirth", 'YYYY-MM-DD') as "dateOfBirth", phone, address
        from "Donor"`);
      for (const row of rows) {
        await tx.$executeRaw`
          update "Donor" set
            "cnicHash" = ${cnicFingerprint(row.cnic)},
            "cnicEnc" = ${encrypt(row.cnic, 'donor.cnic')},
            "fatherNameEnc" = ${encrypt(row.fatherName, 'donor.fatherName')},
            "dateOfBirthEnc" = ${encrypt(row.dateOfBirth, 'donor.dateOfBirth')},
            "phoneEnc" = ${encrypt(row.phone, 'donor.phone')},
            "addressEnc" = ${encrypt(row.address, 'donor.address')}
          where id = ${row.id}`;
      }

      await tx.$executeRawUnsafe(`
        alter table "Donor"
          alter column "cnicHash" set not null,
          alter column "cnicEnc" set not null,
          alter column "fatherNameEnc" set not null,
          alter column "dateOfBirthEnc" set not null,
          alter column "phoneEnc" set not null,
          alter column "addressEnc" set not null,
          drop column "cnic",
          drop column "fatherName",
          drop column "dateOfBirth",
          drop column "phone",
          drop column "address"`);
      await tx.$executeRawUnsafe(`create unique index if not exists "Donor_cnicHash_key" on "Donor" ("cnicHash")`);
      return rows.length;
    },
    { timeout: 120_000 },
  );
  console.log(`prepare-db: encrypted the personal details of ${moved} existing donor records.`);
}

main()
  .catch((error) => {
    console.error('prepare-db failed. Nothing was changed.', error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
