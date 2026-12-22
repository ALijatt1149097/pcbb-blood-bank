// Demo data for donor rides and thank-you gifts, called by seed.ts.
//
// It gives the demo something to show on day one: partner fruit shops in
// every city, a shop account, gifts at every stage (ready, collected,
// expired) and a history of finished rides. All of it is made up: the shops
// do not exist and no ride was ever driven. Like the rest of the seed it
// only adds what is missing and never changes what is already there.
import type { PrismaClient } from '@prisma/client';
import { centresIn } from './lib/centres.js';
import { addDays, bankToday } from './lib/dates.js';
import { GIFT_VALID_DAYS, giftFingerprint, newGiftCode } from './lib/gifts.js';
import { decrypt, encrypt } from './lib/pii.js';
import { book, partnerById, quote, track } from './lib/ridePartner.js';
import { sealAddress } from './lib/rides.js';

const HOUR_MS = 3600 * 1000;

// Two made-up fruit shops in each city the demo covers.
const SHOPS = [
  { name: 'Green Basket Fruits', city: 'Karachi', area: 'Saddar', address: 'Shop 4, Market Lane, Saddar, Karachi' },
  { name: 'Sunrise Fruit Corner', city: 'Karachi', area: 'Gulshan', address: 'Shop 11, Block 2, Gulshan, Karachi' },
  { name: 'Orchard Lane Fruit Shop', city: 'Lahore', area: 'Gulberg', address: '18 Orchard Lane, Gulberg, Lahore' },
  { name: 'Sweet Season Fruits', city: 'Lahore', area: 'Model Town', address: 'Shop 7, C Block Market, Model Town, Lahore' },
  { name: 'Hilltop Fresh Fruit', city: 'Islamabad', area: 'G-9', address: 'Shop 2, G-9 Market, Islamabad' },
  { name: 'Blue Area Fruit Point', city: 'Islamabad', area: 'Blue Area', address: 'Shop 30, Plaza Row, Blue Area, Islamabad' },
  { name: 'Garrison Fruit Basket', city: 'Rawalpindi', area: 'Cantt', address: '6 Bank Road, Cantt, Rawalpindi' },
  { name: 'Morning Market Fruits', city: 'Rawalpindi', area: 'Satellite Town', address: 'Shop 9, B Block, Satellite Town, Rawalpindi' },
  { name: 'Clock Tower Fruit House', city: 'Faisalabad', area: 'Civil Lines', address: '12 Bazaar Road, Civil Lines, Faisalabad' },
  { name: 'Harvest Day Fruits', city: 'Faisalabad', area: 'Peoples Colony', address: 'Shop 5, D Ground, Peoples Colony, Faisalabad' },
  { name: 'Mango City Fruit Shop', city: 'Multan', area: 'Cantt', address: '3 Mall Road, Cantt, Multan' },
  { name: 'Shrine Road Fresh Fruit', city: 'Multan', area: 'Saddar', address: 'Shop 21, Shrine Road, Saddar, Multan' },
  { name: 'Khyber Fresh Fruits', city: 'Peshawar', area: 'University Road', address: '44 University Road, Peshawar' },
  { name: 'Old City Fruit Corner', city: 'Peshawar', area: 'Saddar', address: 'Shop 8, Saddar Bazaar, Peshawar' },
  { name: 'Valley Orchard Fruits', city: 'Quetta', area: 'Cantt', address: '10 Staff Road, Cantt, Quetta' },
  { name: 'Apple Garden Fruit Shop', city: 'Quetta', area: 'Jinnah Road', address: 'Shop 15, Jinnah Road, Quetta' },
];

const SHOP_ACCOUNTS = [
  { email: 'shop@pcbb.test', fullName: 'Demo Partner Shop', shop: 'Green Basket Fruits' },
  // A second shop, to show that one shop is not shown another shop's till.
  { email: 'shop2@pcbb.test', fullName: 'Demo Partner Shop (Lahore)', shop: 'Orchard Lane Fruit Shop' },
];

/** How far back the demo history reaches: gifts and rides for donations of the last 45 days. */
const HISTORY_DAYS = 45;

export async function seedCare(prisma: PrismaClient, { passwordHash }: { passwordHash: string }): Promise<{ shops: number; gifts: number; rides: number }> {
  const today = bankToday();

  // ------------------------------------------------- Shops and their accounts
  let shops = 0;
  for (const shop of SHOPS) {
    const existing = await prisma.partnerShop.findUnique({ where: { name: shop.name }, select: { id: true } });
    if (!existing) {
      await prisma.partnerShop.create({ data: shop });
      shops++;
    }
  }
  const allShops = await prisma.partnerShop.findMany({ orderBy: { name: 'asc' } });
  for (const account of SHOP_ACCOUNTS) {
    const shop = allShops.find((s) => s.name === account.shop);
    if (!shop) continue;
    await prisma.user.upsert({
      where: { email: account.email },
      update: {},
      create: { email: account.email, fullName: account.fullName, role: 'PARTNER_SHOP', shopId: shop.id, passwordHash },
    });
  }
  const tillOf = new Map<string, string>();
  for (const user of await prisma.user.findMany({ where: { role: 'PARTNER_SHOP', shopId: { not: null } }, select: { id: true, shopId: true } })) {
    tillOf.set(user.shopId!, user.id);
  }

  // The donations the history is built on: the recent ones, and the demo
  // donor's latest, so that the demo donor has something to look back on.
  const demoDonor = await prisma.donor.findFirst({ where: { user: { email: 'donor@pcbb.test' } }, select: { id: true } });
  const recent = await prisma.donation.findMany({
    where: { donatedAt: { gte: addDays(today, -HISTORY_DAYS) } },
    orderBy: [{ donatedAt: 'asc' }, { serial: 'asc' }],
    include: { donor: true },
  });
  const demoLatest = demoDonor
    ? await prisma.donation.findFirst({ where: { donorId: demoDonor.id }, orderBy: { donatedAt: 'desc' }, include: { donor: true } })
    : null;
  const donations = demoLatest && !recent.some((d) => d.id === demoLatest.id) ? [...recent, demoLatest] : recent;

  // -------------------------------------------------------------------- Gifts
  // Only into an empty table. Once the blood bank has issued a gift of its
  // own, the demo history is never topped up again.
  let gifts = 0;
  if ((await prisma.giftVoucher.count()) === 0) {
    const rows = donations.map((donation, n) => {
      const expiresOn = addDays(donation.donatedAt, GIFT_VALID_DAYS);
      const cityShops = allShops.filter((shop) => shop.city === donation.donor.city);
      const shop = cityShops[n % Math.max(1, cityShops.length)];
      // Two in three donors of the older donations came for their gift, a
      // few days after donating. Gifts of the last week are mostly waiting.
      const age = Math.round((today.getTime() - donation.donatedAt.getTime()) / (24 * HOUR_MS));
      const collected = Boolean(shop) && (donation.id === demoLatest?.id || (age > 7 ? n % 3 !== 0 : n % 4 === 0));
      const collectedAt = new Date(Math.min(addDays(donation.donatedAt, 1 + (n % 5)).getTime() + (9 + (n % 8)) * HOUR_MS, Date.now() - HOUR_MS));
      const code = newGiftCode();
      return {
        donorId: donation.donorId,
        donationId: donation.id,
        codeHash: giftFingerprint(code),
        codeEnc: encrypt(code, 'gift.code'),
        expiresOn,
        // Issued on the day of the donation, around midday at the blood bank.
        createdAt: new Date(donation.donatedAt.getTime() + 7 * HOUR_MS),
        ...(collected && collectedAt.getTime() > donation.donatedAt.getTime()
          ? { status: 'REDEEMED' as const, redeemedAt: collectedAt, shopId: shop!.id, redeemedById: tillOf.get(shop!.id) ?? null }
          : {}),
      };
    });
    gifts = (await prisma.giftVoucher.createMany({ data: rows, skipDuplicates: true })).count;
  }

  // -------------------------------------------------------------------- Rides
  // Every fourth of those donors came by a free ride and went home by one.
  // Again only into an empty table.
  let rides = 0;
  if ((await prisma.ride.count()) === 0) {
    const longAfter = new Date(Date.now() + 24 * HOUR_MS);
    const chosen = donations.filter((donation, n) => donation.id === demoLatest?.id || n % 4 === 1);
    for (const [n, donation] of chosen.entries()) {
      const centre = centresIn(donation.donor.city)[0];
      if (!centre) continue;
      const address = decrypt(donation.donor.addressEnc, 'donor.address');
      const partner = partnerById(n % 3 === 0 ? 'INDRIVE' : 'BYKEA')!;
      const offer = quote(address, centre.id).find((option) => option.partner === partner.id)!;
      // To the centre in the morning, home about an hour and a half later.
      const morning = new Date(donation.donatedAt.getTime() + (4 + (n % 5)) * HOUR_MS + (n % 4) * 15 * 60 * 1000);
      for (const [direction, bookedAt] of [['TO_CENTRE', morning], ['HOME', new Date(morning.getTime() + 1.5 * HOUR_MS)]] as const) {
        // Nothing from the future: a donation recorded today has no ride yet.
        if (bookedAt.getTime() > Date.now() - HOUR_MS) continue;
        const partnerRef = book(partner);
        // One demo donor called their ride home off before the driver came.
        const cancelled = direction === 'HOME' && n % 11 === 5;
        const journey = track({ partner: partner.id, partnerRef, bookedAt, pickupAt: bookedAt, distanceKm: offer.distanceKm }, longAfter);
        const steps = cancelled ? journey.steps.slice(0, 2) : journey.steps;
        const cancelledAt = cancelled ? new Date(steps[steps.length - 1]!.at.getTime() + 5000) : null;
        await prisma.ride.create({
          data: {
            donorId: donation.donorId,
            direction,
            centreId: centre.id,
            addressEnc: sealAddress(address),
            partner: partner.id,
            partnerRef,
            pickupAt: bookedAt,
            distanceKm: offer.distanceKm,
            fareRupees: offer.fareRupees,
            consentAt: bookedAt,
            createdAt: bookedAt,
            status: cancelled ? 'CANCELLED' : 'COMPLETED',
            driverName: journey.driver?.name,
            vehicle: journey.driver?.vehicle,
            plate: journey.driver?.plate,
            completedAt: cancelled ? null : steps[steps.length - 1]!.at,
            cancelledAt,
            events: {
              create: [
                ...steps.map((step) => ({ status: step.status, at: step.at })),
                ...(cancelledAt ? [{ status: 'CANCELLED' as const, at: cancelledAt }] : []),
              ],
            },
          },
        });
        rides++;
      }
    }
  }

  return { shops, gifts, rides };
}
