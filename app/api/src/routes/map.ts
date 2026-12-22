// The map: where the PCBB centres, the hospitals and the coming blood drives
// are, and how much blood each centre has.
//
// Anyone may read it, signed in or not. The rule for what a visitor gets is
// the same as for the home page: places and levels, nothing about a person.
// A visitor is told whether a centre has "enough", "low" or "none" of a
// blood group. The exact number of bags is for staff.
import { Router } from 'express';
import type { Role } from '@prisma/client';
import { BLOOD_GROUPS } from '../lib/bloodGroups.js';
import { CENTRES } from '../lib/centres.js';
import { bankToday, dayString } from '../lib/dates.js';
import { driveInclude, drivePublic, openForSignup } from '../lib/drives.js';
import { loadForecast, mostNeeded } from '../lib/forecast.js';
import { centrePoint, CITIES, cityPoint, MAIN_CENTRE_ID } from '../lib/geo.js';
import { handle, limiter } from '../lib/http.js';
import { prisma } from '../lib/prisma.js';
import { remember } from '../lib/remember.js';
import { usable } from '../lib/stock.js';
import { optionalAuth } from '../middleware/auth.js';

export const mapRouter = Router();

/** How long the map's answer is reused, by this server and by browsers. */
export const MAP_SECONDS = 60;
/** A centre with fewer usable bags of a group than this is shown as "low" for that group. */
export const CENTRE_LOW_STOCK_UNITS = 3;

export type CentreLevel = 'OK' | 'LOW' | 'OUT';
export const centreLevelOf = (bags: number): CentreLevel => (bags === 0 ? 'OUT' : bags < CENTRE_LOW_STOCK_UNITS ? 'LOW' : 'OK');

/** Who is told the number of bags, not only the level: the roles that already see stock numbers. */
const seesCounts = (role: Role | undefined): boolean =>
  role !== undefined && ['SUPER_ADMIN', 'BANK_STAFF', 'LAB_TECH', 'AUDITOR', 'HOSPITAL_STAFF'].includes(role);

/** Everything on the map, with the numbers of bags. Kept for a minute (see remember.ts). */
export const mapData = remember(MAP_SECONDS, async () => {
  const today = bankToday();
  const [rows, hospitals, drives, forecast] = await Promise.all([
    prisma.bloodUnit.groupBy({ by: ['centreId', 'bloodGroup'], where: usable(today), _count: { _all: true } }),
    prisma.hospital.findMany({ orderBy: { name: 'asc' }, select: { name: true, city: true } }),
    prisma.bloodDrive.findMany({ where: openForSignup(today), orderBy: [{ day: 'asc' }, { serial: 'asc' }], include: driveInclude }),
    loadForecast(today),
  ]);
  // Bags from before centres were tracked have no centre: they are at the main bank.
  const count = new Map<string, number>();
  for (const row of rows) {
    const key = `${row.centreId ?? MAIN_CENTRE_ID} ${row.bloodGroup}`;
    count.set(key, (count.get(key) ?? 0) + row._count._all);
  }
  return {
    today: dayString(today)!,
    lowBelow: CENTRE_LOW_STOCK_UNITS,
    mostNeeded: mostNeeded(forecast),
    cities: Object.entries(CITIES).map(([name, point]) => ({ name, ...point })),
    centres: CENTRES.map((centre) => {
      const stock = BLOOD_GROUPS.map((bloodGroup) => {
        const available = count.get(`${centre.id} ${bloodGroup}`) ?? 0;
        return { bloodGroup, available, level: centreLevelOf(available) };
      });
      return {
        id: centre.id,
        name: centre.name,
        city: centre.city,
        address: centre.address,
        main: centre.id === MAIN_CENTRE_ID,
        ...centrePoint(centre),
        total: stock.reduce((sum, group) => sum + group.available, 0),
        stock,
      };
    }),
    // A hospital is shown where its city is. One in a city PCBB has no position for is left off the map.
    hospitals: hospitals.flatMap((hospital) => {
      const point = cityPoint(hospital.city);
      return point ? [{ name: hospital.name, city: hospital.city, ...point }] : [];
    }),
    drives: drives.map((drive) => drivePublic(drive, today)).filter((drive) => drive.latitude !== null),
  };
});

type MapData = Awaited<ReturnType<typeof mapData>>;

/** The same map without any number of bags: what a visitor or a donor is given. */
export function withoutCounts(data: MapData) {
  return {
    ...data,
    centres: data.centres.map(({ total: _total, stock, ...centre }) => ({
      ...centre,
      stock: stock.map(({ bloodGroup, level }) => ({ bloodGroup, level })),
    })),
  };
}

// Anyone on the internet can call this, so one address gets a fair share and no more.
const mapLimiter = limiter(120, 1, 'Too many requests. Try again in a minute');

mapRouter.get('/', mapLimiter, optionalAuth, handle(async (req, res) => {
  const data = await mapData();
  if (seesCounts(req.user?.role)) {
    // The answer depends on who asks, so a shared cache must not keep it.
    res.set('Cache-Control', 'private, no-store');
    res.json({ ...data, counts: true });
    return;
  }
  res.set('Cache-Control', req.user ? 'private, no-store' : `public, max-age=${MAP_SECONDS}`);
  res.json({ ...withoutCounts(data), counts: false });
}));
