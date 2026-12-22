// Places on the map: how far apart two points are, and where a longitude and
// latitude fall on the flat picture of Pakistan (see pakistanOutline.ts).
import { OUTLINE } from './pakistanOutline';

export interface Point {
  latitude: number;
  longitude: number;
}

const EARTH_RADIUS_KM = 6371;
const radians = (degrees: number): number => (degrees * Math.PI) / 180;

/** The distance between two points over the ground, in kilometres (the haversine formula). */
export function distanceKm(a: Point, b: Point): number {
  const dLat = radians(b.latitude - a.latitude);
  const dLon = radians(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

/** 0.4 becomes "under 1 km", 12.3 becomes "12 km", 1031 becomes "1,030 km". */
export function formatKm(km: number): string {
  if (km < 1) return 'under 1 km';
  const rounded = km < 100 ? Math.round(km) : Math.round(km / 10) * 10;
  return `${rounded.toLocaleString('en-GB')} km`;
}

/** Where a point falls on the flat map, in the same units as the outline. */
export function project(point: Point): { x: number; y: number } {
  return {
    x: (point.longitude - OUTLINE.west) * OUTLINE.unitsPerDegreeLongitude,
    y: (OUTLINE.north - point.latitude) * OUTLINE.unitsPerDegreeLatitude,
  };
}

/** One unit of the flat map is this many kilometres on the ground (a degree of latitude is about 111 km). */
export const KM_PER_UNIT = 111.19 / OUTLINE.unitsPerDegreeLatitude;
