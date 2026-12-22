// The shapes of the values people type in, checked the same way everywhere.
import { z } from 'zod';
import { CNIC_PATTERN } from './nadra.js';

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;

export const cnicField = z
  .string({ message: 'Enter the CNIC number' })
  .trim()
  .regex(CNIC_PATTERN, 'CNIC must look like 12345-1234567-1');

// "Today" starts up to 14 hours earlier in some parts of the world than on
// the server's clock (which runs on UTC). Pakistan is 5 hours ahead. Without
// this allowance, a date typed just after midnight would look like tomorrow.
const AHEAD_OF_UTC_MS = 14 * 3600 * 1000;

/** A real calendar day written as YYYY-MM-DD, today or earlier. */
export const pastDateField = (name: string) =>
  z
    .string({ message: `Enter the ${name}` })
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, `Enter the ${name} as year-month-day, for example 1990-05-21`)
    .refine((value) => {
      const time = Date.parse(`${value}T00:00:00Z`);
      // Date.parse turns 2023-02-31 into 3 March. Reading it back catches that.
      return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value && time <= Date.now() + AHEAD_OF_UTC_MS;
    }, `The ${name} is not a real date in the past`);

export const emailField = z
  .string({ message: 'Enter an email address' })
  .trim()
  .toLowerCase()
  .max(254, 'That email address is too long')
  .email('Enter a valid email address, for example name@example.com');

/** Accepts 03001234567 or 0300-1234567 and always stores 0300-1234567. */
export const phoneField = z
  .string({ message: 'Enter a mobile number' })
  .trim()
  .regex(/^03\d{2}-?\d{7}$/, 'Phone must look like 0300-1234567')
  .transform((value) => {
    const digits = value.replace('-', '');
    return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  });

export const bloodGroupField = z.enum(BLOOD_GROUPS, { message: 'Choose a blood group from the list' });

// Only the outer size is checked here. The real rules are in credentials.ts.
export const passwordField = z.string({ message: 'Enter a password' }).min(1, 'Enter a password').max(200, 'That password is too long');

/** The three card details that prove to the ID service who someone is. */
export const identityFields = {
  cnic: cnicField,
  dateOfBirth: pastDateField('date of birth'),
  cnicIssueDate: pastDateField('card issue date'),
};
