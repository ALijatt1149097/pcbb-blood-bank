// Where things are, for the map: the coordinates of each PCBB centre, of the
// cities a blood drive can be held in, and the distance between two points.
//
// The list of centres itself is in centres.ts, which several parts of the
// app share and which holds no coordinates. So they are kept here, by the
// centre's id. The coordinates are those of the city, not of a building:
// the addresses are made up, and a map of the whole country does not need
// more than that.
import { CENTRES, type Centre } from './centres.js';

export interface Point {
  latitude: number;
  longitude: number;
}

/**
 * The cities PCBB knows the position of, north to south. A blood drive is
 * held in one of these, and a visitor can pick one to see what is near them.
 */
export const CITIES: Readonly<Record<string, Point>> = {
  Gilgit: { latitude: 35.9208, longitude: 74.3144 },
  Muzaffarabad: { latitude: 34.37, longitude: 73.4711 },
  Mardan: { latitude: 34.1986, longitude: 72.0404 },
  Abbottabad: { latitude: 34.1688, longitude: 73.2215 },
  Peshawar: { latitude: 34.0151, longitude: 71.5249 },
  Islamabad: { latitude: 33.6844, longitude: 73.0479 },
  Rawalpindi: { latitude: 33.5651, longitude: 73.0169 },
  Sialkot: { latitude: 32.4945, longitude: 74.5229 },
  Gujranwala: { latitude: 32.1877, longitude: 74.1945 },
  Sargodha: { latitude: 32.0836, longitude: 72.6711 },
  Lahore: { latitude: 31.5204, longitude: 74.3587 },
  Faisalabad: { latitude: 31.4504, longitude: 73.135 },
  Quetta: { latitude: 30.1798, longitude: 66.975 },
  Multan: { latitude: 30.1575, longitude: 71.5249 },
  Bahawalpur: { latitude: 29.3956, longitude: 71.6836 },
  Sukkur: { latitude: 27.7052, longitude: 68.8574 },
  Larkana: { latitude: 27.557, longitude: 68.2028 },
  Hyderabad: { latitude: 25.396, longitude: 68.3578 },
  Gwadar: { latitude: 25.1264, longitude: 62.3225 },
  Karachi: { latitude: 24.8607, longitude: 67.0011 },
};

export const CITY_NAMES = Object.keys(CITIES);

/** The position of a city, whatever the capital letters. Undefined for a city that is not on the list. */
export function cityPoint(city: string): Point | undefined {
  const wanted = city.trim().toLowerCase();
  const name = CITY_NAMES.find((known) => known.toLowerCase() === wanted);
  return name ? CITIES[name] : undefined;
}

/** The name of a city as the list spells it, or undefined. */
export const knownCity = (city: string): string | undefined => CITY_NAMES.find((known) => known.toLowerCase() === city.trim().toLowerCase());

/**
 * The main bank. Bags from before centres were tracked, and donations whose
 * "where the blood was given" names no centre, count as held here.
 */
export const MAIN_CENTRE_ID = 'ISB';

/** Where a centre is. Every centre is in a city on the list above. */
export function centrePoint(centre: Centre): Point {
  const point = cityPoint(centre.city);
  if (!point) throw new Error(`No coordinates for the city of centre ${centre.id}. Add ${centre.city} to CITIES in geo.ts.`);
  return point;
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

/** The centre closest to a point. Its team runs a blood drive held there. */
export function nearestCentre(point: Point): Centre {
  let best = CENTRES[0]!;
  let bestKm = Infinity;
  for (const centre of CENTRES) {
    const km = distanceKm(point, centrePoint(centre));
    if (km < bestKm) {
      best = centre;
      bestKm = km;
    }
  }
  return best;
}

/**
 * The centre a donation's bag goes to, read from the "where the blood was
 * given" text: a centre's own name, or a place whose name holds the name of
 * a city that has a centre. Anything else goes to the main bank.
 */
export function centreIdForLocation(location: string | null | undefined): string {
  const text = (location ?? '').trim().toLowerCase();
  if (!text) return MAIN_CENTRE_ID;
  const byName = CENTRES.find((centre) => centre.name.toLowerCase() === text);
  if (byName) return byName.id;
  const byCity = CENTRES.find((centre) => text.includes(centre.city.toLowerCase()));
  return byCity?.id ?? MAIN_CENTRE_ID;
}
