// Thank-you gifts: a donor who has given blood collects a small gift at a
// partner fruit shop, with a code.
//
// The shops are made up (see seed-care.ts). No real shop is involved.
import { randomInt } from 'node:crypto';
import type { GiftVoucher, PartnerShop, Prisma } from '@prisma/client';
import { addDays, bankToday, dayString, daysBetween } from './dates.js';
import { decrypt, encrypt, fingerprint } from './pii.js';

// ---------------------------------------------------------------- The rules

/** What the donor collects. One kind of gift, the same for everyone. */
export const GIFT = { label: 'Fresh fruit basket', valueRupees: 500 } as const;
/** A gift can be collected for this many days after the donation is recorded. */
export const GIFT_VALID_DAYS = 30;
/**
 * A donation typed in from an old paper record earns no gift. Only one that
 * was given in the last few days does.
 */
export const GIFT_FOR_DONATIONS_WITHIN_DAYS = 7;

const CODE_LABEL = 'gift.code';
// Letters and digits that are hard to mix up when read out or copied by
// hand (no 0 and O, no 1, I and L). The same set the recovery codes use.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/**
 * A new gift code, for example FRUIT-7KQ2-M9XD-P4TB. Twelve random
 * characters from 31 give about 59 bits: far too many to guess at a shop's
 * till, which also limits how often a code may be tried.
 */
export function newGiftCode(): string {
  const group = () => Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
  return `FRUIT-${group()}-${group()}-${group()}`;
}

/** People type codes in lower case, with spaces, or without the dashes. All of those are accepted. */
const tidyCode = (code: string): string => code.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^FRUIT/, '');

/** True when the text could be a gift code at all. Saves a database lookup for nonsense. */
export const looksLikeGiftCode = (code: string): boolean => new RegExp(`^[${CODE_ALPHABET}]{12}$`).test(tidyCode(code));

/** What is stored instead of the code, to find the voucher by. */
export const giftFingerprint = (code: string): string => fingerprint(tidyCode(code), 'gift');

/** The gift number shown to people, for example GIFT-2026-000031. It is not the code. */
export const giftNumberOf = (gift: { serial: number; createdAt: Date }): string =>
  `GIFT-${gift.createdAt.getUTCFullYear()}-${String(gift.serial).padStart(6, '0')}`;

/** READY to collect, COLLECTED, or EXPIRED (the last day has passed and nobody came). */
export type GiftState = 'READY' | 'COLLECTED' | 'EXPIRED';

export function giftState(gift: { status: GiftVoucher['status']; expiresOn: Date }, today: Date = bankToday()): GiftState {
  if (gift.status === 'REDEEMED') return 'COLLECTED';
  return gift.expiresOn < today ? 'EXPIRED' : 'READY';
}

// ------------------------------------------------------------------ Issuing

type Db = Prisma.TransactionClient;

/**
 * Creates the gift for a donation that was just recorded, and returns it
 * with its code. Returns null when the donation is too old to earn one.
 * Call it inside the transaction that saves the donation, so there is never
 * a donation whose gift went missing, or a gift without a donation.
 */
export async function issueGift(db: Db, donation: { id: string; donorId: string; donatedAt: Date }, today: Date = bankToday()) {
  if (daysBetween(donation.donatedAt, today) > GIFT_FOR_DONATIONS_WITHIN_DAYS) return null;
  const code = newGiftCode();
  const voucher = await db.giftVoucher.create({
    data: {
      donorId: donation.donorId,
      donationId: donation.id,
      codeHash: giftFingerprint(code),
      codeEnc: encrypt(code, CODE_LABEL),
      expiresOn: addDays(today, GIFT_VALID_DAYS),
    },
  });
  return { voucher, code };
}

// ------------------------------------------------------------ What goes out

type GiftRow = GiftVoucher & { shop?: Pick<PartnerShop, 'name' | 'area' | 'city'> | null; donor?: { id: string; fullName: string } };

/**
 * One gift, as a list shows it. The code is added only when `withCode` is
 * true, which the routes set for the donor who owns the gift and for nobody
 * else. Staff and auditors see that a gift exists and whether it was
 * collected, never the code that collects it.
 */
export function giftView(row: GiftRow, { withCode = false, withDonor = false } = {}, today: Date = bankToday()) {
  const state = giftState(row, today);
  return {
    id: row.id,
    number: giftNumberOf(row),
    label: GIFT.label,
    valueRupees: GIFT.valueRupees,
    state,
    issuedAt: row.createdAt,
    expiresOn: dayString(row.expiresOn),
    daysLeft: state === 'READY' ? daysBetween(today, row.expiresOn) : null,
    collectedAt: row.redeemedAt,
    collectedAtShop: row.shop ? `${row.shop.name}, ${row.shop.area}` : null,
    ...(withCode && state === 'READY' ? { code: decrypt(row.codeEnc, CODE_LABEL) } : {}),
    ...(withDonor && row.donor ? { donor: row.donor } : {}),
  };
}

export const shopView = (shop: PartnerShop) => ({ id: shop.id, name: shop.name, area: shop.area, city: shop.city, address: shop.address });
