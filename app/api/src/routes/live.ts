// /api/live: the live map of a public appeal, and rides sent to where a
// donor is standing. The rules are in lib/live.ts.
//
// Who may do what, for one appeal:
//   the person who posted it (or the staff of its hospital)
//                              see every donor who is sharing, share their own
//                              position, send a ride to a donor who allowed it
//   a donor whose offer stands see the requester and the places, share their
//                              own position, book their own ride to the hospital
//   BANK_STAFF, SUPER_ADMIN    look only
//   everyone else              "not found"
//
// All of it only while the appeal is open.
import { Router, type Request } from 'express';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { appealNumberOf } from '../lib/appeals.js';
import { audit } from '../lib/audit.js';
import { centresIn } from '../lib/centres.js';
import { MAIN_CENTRE_ID } from '../lib/geo.js';
import { firstProblem, handle, limiter, Refusal } from '../lib/http.js';
import {
  driveKm, driverPoint, forgetStale, hospitalPoint, isFresh, isLive, LIVE_FORGET_MINUTES, LIVE_STALE_SECONDS, liveRoleOf, openFix, placesOf,
  RIDE_MAX_KM, RIDE_POSITION_MAX_MINUTES, RIDES_PER_OFFER, sealFix, sealRidePoint, type LiveRole,
} from '../lib/live.js';
import { prisma } from '../lib/prisma.js';
import { book, partnerById, quoteForKm } from '../lib/ridePartner.js';
import { OPEN_RIDE_STATUSES, partnersView, rideNumberOf, sealAddress, syncOpenRides, syncRide } from '../lib/rides.js';
import { requireAuth } from '../middleware/auth.js';

export const liveRouter = Router();
liveRouter.use(requireAuth);

// A device sends its position every few seconds, and the map asks as often.
const readLimiter = limiter(240, 5, 'The map is being asked too often from here. Wait a minute');
const writeLimiter = limiter(120, 5, 'Positions are being sent too often from here. Wait a minute');
const bookingLimiter = limiter(20, 15, 'Too many ride bookings from here. Try again in a few minutes');

const appealInclude = {
  offers: { include: { donor: { select: { id: true, fullName: true } } } },
} satisfies Prisma.AppealInclude;

/**
 * Loads the appeal and says what this person is in it. Someone with no
 * place in it gets "not found", the same answer as for an appeal that does
 * not exist, so that appeal ids cannot be probed.
 */
async function enter(req: Request) {
  const id = z.string().trim().min(1).max(40).safeParse(req.params.id);
  const appeal = id.success ? await prisma.appeal.findUnique({ where: { id: id.data }, include: appealInclude }) : null;
  const part = appeal ? liveRoleOf(appeal, req.user!) : null;
  if (!appeal || !part) throw new Refusal(404, 'Not found');
  return { appeal, ...part };
}

const CANCELLABLE = ['BOOKED', 'DRIVER_ASSIGNED', 'ARRIVED'];

// ------------------------------------------------------------------ The map

liveRouter.get('/appeals/:id', readLimiter, handle(async (req, res) => {
  const { appeal, role, offer: myOffer } = await enter(req);
  const now = new Date();
  const user = req.user!;
  res.set('Cache-Control', 'no-store');

  await forgetStale(appeal, now);
  const live = isLive(appeal);
  const head = { id: appeal.id, number: appealNumberOf(appeal), hospitalName: appeal.hospitalName, city: appeal.city };
  const rules = { staleSeconds: LIVE_STALE_SECONDS, forgetMinutes: LIVE_FORGET_MINUTES, ridePositionMinutes: RIDE_POSITION_MAX_MINUTES };
  if (!live) {
    // Over: nobody is shown, and nothing more is accepted.
    res.json({ appeal: head, live: false, me: { role, sharing: false, rideOk: false, canShare: false, offerId: null }, places: [], people: [], rides: [], donors: [], partners: [], rules });
    return;
  }

  const standing = appeal.offers.filter((offer) => offer.status === 'OFFERED');
  await syncOpenRides({ offerId: { in: appeal.offers.map((offer) => offer.id) } }, now);
  const [positions, rideRows] = await Promise.all([
    prisma.livePosition.findMany({ where: { appealId: appeal.id } }),
    prisma.ride.findMany({ where: { offer: { appealId: appeal.id } }, orderBy: { createdAt: 'desc' } }),
  ]);

  const byUser = new Map(positions.map((position) => [position.userId, position]));
  const offerOfUser = new Map(standing.map((offer) => [offer.userId, offer]));
  const mine = byUser.get(user.id);

  // A donor sees the requester and themselves. Never another donor.
  const people = positions
    .filter((position) => role !== 'DONOR' || position.userId === user.id || !offerOfUser.has(position.userId))
    .map((position) => {
      const offer = offerOfUser.get(position.userId);
      const fix = openFix(position.pointEnc);
      const isMe = position.userId === user.id;
      return {
        key: position.id,
        kind: offer ? ('DONOR' as const) : ('REQUESTER' as const),
        label: isMe ? 'You' : offer ? offer.donor.fullName : 'The person who asked',
        isMe,
        offerId: offer?.id ?? null,
        point: { latitude: fix.latitude, longitude: fix.longitude },
        accuracy: fix.accuracy,
        updatedAt: position.updatedAt,
        stale: now.getTime() - position.updatedAt.getTime() > LIVE_STALE_SECONDS * 1000,
      };
    });

  const offerById = new Map(appeal.offers.map((offer) => [offer.id, offer]));
  const rides = rideRows
    .filter((ride) => role !== 'DONOR' || ride.offerId === myOffer?.id)
    // Finished and cancelled rides stay on the list for an hour, then leave it.
    .filter((ride) => OPEN_RIDE_STATUSES.includes(ride.status) || now.getTime() - (ride.completedAt ?? ride.cancelledAt ?? ride.createdAt).getTime() < 3600 * 1000)
    .map((ride) => {
      const partner = partnerById(ride.partner);
      const offer = offerById.get(ride.offerId!);
      return {
        id: ride.id,
        number: rideNumberOf(ride),
        offerId: ride.offerId,
        donorName: role === 'DONOR' ? 'You' : (offer?.donor.fullName ?? 'A donor'),
        partner: { id: ride.partner, name: partner?.name ?? ride.partner, vehicleLabel: partner?.vehicleLabel ?? 'Car' },
        status: ride.status,
        driver: ride.driverName ? { name: ride.driverName, vehicle: ride.vehicle, plate: ride.plate } : null,
        driverPoint: OPEN_RIDE_STATUSES.includes(ride.status) ? driverPoint(ride, now) : null,
        fareRupees: ride.fareRupees,
        distanceKm: ride.distanceKm,
        bookedByMe: ride.bookedById === user.id,
        can: { cancel: role !== 'STAFF' && CANCELLABLE.includes(ride.status) },
      };
    });

  const drop = hospitalPoint(appeal);
  /** May a ride be sent for this offer right now? Null when yes, otherwise why not. */
  const rideProblem = (offerId: string, userId: string, asOwner: boolean): string | null => {
    const position = byUser.get(userId);
    const taken = rideRows.filter((ride) => ride.offerId === offerId);
    if (!drop) return `${appeal.city} is not on the PCBB map yet, so rides are not offered there`;
    if (taken.some((ride) => OPEN_RIDE_STATUSES.includes(ride.status))) return 'A ride is already on its way';
    if (taken.some((ride) => ride.status === 'COMPLETED')) return 'The ride for this donation has been taken';
    if (taken.length >= RIDES_PER_OFFER) return 'No more rides can be booked for this donation';
    if (!position) return asOwner ? 'This donor is not sharing a location' : 'Share your location first, so the driver knows where to come';
    if (asOwner && !position.rideOk) return 'This donor has not allowed a ride to be sent';
    if (!isFresh(position, RIDE_POSITION_MAX_MINUTES, now)) return asOwner ? 'The donor’s location is too old. Ask them to open this page' : 'Your location is too old. Keep this page open for a moment';
    const fix = openFix(position.pointEnc);
    if (driveKm(fix, drop) > RIDE_MAX_KM) return `That is more than ${RIDE_MAX_KM} km from the hospital, too far for a ride`;
    return null;
  };
  const optionsFor = (userId: string) => {
    const position = byUser.get(userId);
    return position && drop ? quoteForKm(driveKm(openFix(position.pointEnc), drop)) : [];
  };

  // For the person who asked: each donor whose offer stands, and whether a ride can be sent.
  const donors = role === 'DONOR'
    ? []
    : standing.map((offer) => {
        const position = byUser.get(offer.userId);
        const whyNot = rideProblem(offer.id, offer.userId, true);
        return {
          offerId: offer.id,
          name: offer.donor.fullName,
          sharing: Boolean(position),
          rideOk: position?.rideOk ?? false,
          canSendRide: role === 'OWNER' && whyNot === null,
          whyNot: role === 'OWNER' ? whyNot : null,
          rideOptions: role === 'OWNER' && whyNot === null ? optionsFor(offer.userId) : [],
        };
      });

  const myRideProblem = role === 'DONOR' && myOffer ? rideProblem(myOffer.id, user.id, false) : null;
  res.json({
    appeal: head,
    live: true,
    me: {
      role: role satisfies LiveRole,
      sharing: Boolean(mine),
      rideOk: mine?.rideOk ?? false,
      canShare: role !== 'STAFF',
      offerId: myOffer?.id ?? null,
      // A donor may also book their own ride to the hospital.
      canBookRide: role === 'DONOR' && myRideProblem === null,
      whyNoRide: myRideProblem,
      rideOptions: role === 'DONOR' && myRideProblem === null ? optionsFor(user.id) : [],
    },
    places: placesOf(appeal).map((place) => ({ ...place, approximate: true })),
    people,
    rides,
    donors,
    partners: partnersView(),
    rules,
  });
}));

// -------------------------------------------------------- Sharing a position

const positionSchema = z.object({
  latitude: z.number({ message: 'The position is missing' }).min(-90).max(90),
  longitude: z.number({ message: 'The position is missing' }).min(-180).max(180),
  accuracy: z.number().min(0).max(100000).nullish(),
  // A donor's own choice: may the person who asked send a ride here?
  rideOk: z.boolean().optional(),
  // Must be true. A position is never stored without the person's say-so.
  consent: z.literal(true, { errorMap: () => ({ message: 'Agree to share your location first' }) }),
});

liveRouter.put('/appeals/:id/me', writeLimiter, handle(async (req, res) => {
  const { appeal, role } = await enter(req);
  if (role === 'STAFF') throw new Refusal(403, 'Blood bank staff can look at the map but do not share a location');
  if (!isLive(appeal)) throw new Refusal(409, 'This appeal is over, so locations are no longer shared');
  const parsed = positionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Invalid position') });
    return;
  }
  const { latitude, longitude, accuracy = null, rideOk } = parsed.data;
  const now = new Date();
  const key = { appealId_userId: { appealId: appeal.id, userId: req.user!.id } };
  const before = await prisma.livePosition.findUnique({ where: key, select: { id: true } });
  const pointEnc = sealFix({ latitude, longitude, accuracy });
  // Only a donor can allow a ride: the requester is already at the hospital's end.
  const allow = role === 'DONOR' ? rideOk : false;
  const saved = await prisma.livePosition.upsert({
    where: key,
    create: { appealId: appeal.id, userId: req.user!.id, pointEnc, rideOk: allow ?? false, consentAt: now },
    update: { pointEnc, ...(allow === undefined ? {} : { rideOk: allow }) },
  });
  // The log says that sharing began. It never holds the position.
  if (!before) await audit(req, 'LIVE_SHARE_STARTED', 'Appeal', appeal.id, appealNumberOf(appeal));
  res.json({ sharing: true, rideOk: saved.rideOk, updatedAt: saved.updatedAt });
}));

liveRouter.delete('/appeals/:id/me', handle(async (req, res) => {
  // Stopping always works, whatever has happened to the appeal or the offer
  // in the meantime, so it does not go through enter().
  const id = z.string().trim().min(1).max(40).safeParse(req.params.id);
  const gone = id.success ? await prisma.livePosition.deleteMany({ where: { appealId: id.data, userId: req.user!.id } }) : { count: 0 };
  if (gone.count > 0) await audit(req, 'LIVE_SHARE_STOPPED', 'Appeal', id.data!);
  res.json({ sharing: false });
}));

// --------------------------------------------- A ride to where the donor is

const rideSchema = z.object({
  partner: z.string({ message: 'Choose a ride' }).trim().min(1, 'Choose a ride').max(20),
});

liveRouter.post('/appeals/:id/offers/:offerId/ride', bookingLimiter, handle(async (req, res) => {
  const { appeal, role, offer: myOffer } = await enter(req);
  if (!isLive(appeal)) throw new Refusal(409, 'This appeal is over');
  const offer = appeal.offers.find((one) => one.id === req.params.offerId && one.status === 'OFFERED');
  // The person who asked may send a ride to any donor whose offer stands.
  // A donor may book one for themselves only.
  const allowed = offer && (role === 'OWNER' || (role === 'DONOR' && myOffer?.id === offer.id));
  if (!offer || !allowed) throw new Refusal(404, 'Not found');
  const parsed = rideSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Invalid ride details') });
    return;
  }
  const partner = partnerById(parsed.data.partner);
  if (!partner) throw new Refusal(400, 'Choose a ride from the list');
  const drop = hospitalPoint(appeal);
  if (!drop) throw new Refusal(422, `${appeal.city} is not on the PCBB map yet, so rides are not offered there`);

  const now = new Date();
  const asOwner = role === 'OWNER';
  const position = await prisma.livePosition.findUnique({ where: { appealId_userId: { appealId: appeal.id, userId: offer.userId } } });
  if (!position) throw new Refusal(409, asOwner ? 'This donor is not sharing a location' : 'Share your location first, so the driver knows where to come');
  // The donor decides whether someone else may send a car to where they are.
  if (asOwner && !position.rideOk) throw new Refusal(409, 'This donor has not allowed a ride to be sent');
  if (!isFresh(position, RIDE_POSITION_MAX_MINUTES, now)) {
    throw new Refusal(409, asOwner ? 'The donor’s location is too old. Ask them to open this page' : 'Your location is too old. Keep this page open for a moment');
  }
  const pickup = openFix(position.pointEnc);
  const km = driveKm(pickup, drop);
  if (km > RIDE_MAX_KM) throw new Refusal(422, `That is more than ${RIDE_MAX_KM} km from the hospital, too far for a ride`);
  const price = quoteForKm(km).find((option) => option.partner === partner.id)!;

  const ride = await prisma.$transaction(async (tx) => {
    // The donor's row is locked, so two bookings sent at the same moment cannot both get through.
    await tx.$queryRaw`SELECT id FROM "Donor" WHERE id = ${offer.donorId} FOR UPDATE`;
    const open = await tx.ride.count({ where: { donorId: offer.donorId, status: { in: OPEN_RIDE_STATUSES } } });
    if (open > 0) throw new Refusal(409, 'A ride for this donor is already under way. One ride at a time');
    const taken = await tx.ride.findMany({ where: { offerId: offer.id }, select: { status: true } });
    if (taken.some((one) => one.status === 'COMPLETED')) throw new Refusal(409, 'The ride for this donation has been taken');
    if (taken.length >= RIDES_PER_OFFER) throw new Refusal(409, 'No more rides can be booked for this donation');
    const created = await tx.ride.create({
      data: {
        donorId: offer.donorId,
        bookedById: req.user!.id,
        direction: 'TO_CENTRE',
        // The ride goes to the hospital. A centre is still named, because every ride has one in its record.
        centreId: centresIn(appeal.city)[0]?.id ?? MAIN_CENTRE_ID,
        offerId: offer.id,
        placeName: appeal.hospitalName,
        placeAddress: appeal.city,
        addressEnc: sealAddress('The location shared from the donor’s device'),
        pickupPointEnc: sealRidePoint(pickup),
        dropPointEnc: sealRidePoint(drop),
        partner: partner.id,
        partnerRef: book(partner),
        pickupAt: now,
        distanceKm: km,
        fareRupees: price.fareRupees,
        // When the donor agreed that their position may be used.
        consentAt: position.consentAt,
        createdAt: now,
      },
    });
    await tx.rideEvent.create({ data: { rideId: created.id, status: 'BOOKED', at: now } });
    return created;
  });
  // Who booked what for whom. Never where.
  await audit(req, 'RIDE_BOOKED', 'Ride', ride.id, `${rideNumberOf(ride)} TO_HOSPITAL ${partner.id} for donor ${offer.donorId} appeal ${appealNumberOf(appeal)}${asOwner ? ' by requester' : ''}`);
  res.status(201).json({ id: ride.id, number: rideNumberOf(ride), status: ride.status });
}));

liveRouter.post('/appeals/:id/rides/:rideId/cancel', handle(async (req, res) => {
  const { appeal, role, offer: myOffer } = await enter(req);
  if (role === 'STAFF') throw new Refusal(403, 'Cancel this ride from the rides screen');
  const ride = await prisma.ride.findFirst({
    where: { id: req.params.rideId, offer: { appealId: appeal.id }, ...(role === 'DONOR' ? { offerId: myOffer!.id } : {}) },
  });
  if (!ride) throw new Refusal(404, 'Not found');
  const now = new Date();
  // First ask the ride company where the ride is: one that has set off cannot be called off.
  await syncRide(ride, now);
  const changed = await prisma.ride.updateMany({ where: { id: ride.id, status: { in: ['BOOKED', 'DRIVER_ASSIGNED', 'ARRIVED'] } }, data: { status: 'CANCELLED', cancelledAt: now } });
  if (changed.count === 0) throw new Refusal(409, ride.status === 'CANCELLED' ? 'This ride was already cancelled' : 'This ride has set off and can no longer be cancelled');
  await prisma.rideEvent.createMany({ data: [{ rideId: ride.id, status: 'CANCELLED', at: now }], skipDuplicates: true });
  await audit(req, 'RIDE_CANCELLED', 'Ride', ride.id, rideNumberOf(ride));
  res.json({ id: ride.id, status: 'CANCELLED' });
}));
