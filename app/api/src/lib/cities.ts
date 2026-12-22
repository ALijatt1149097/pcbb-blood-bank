// Which cities are near each other.
//
// "Donors nearby" needs a meaning the computer can check. PCBB knows each
// donor's city (from their ID card) and each hospital's city, so nearby
// means: the same city, or a city whose centre is within a set distance.
// Islamabad and Rawalpindi are 14 km apart and count as nearby. Lahore and
// Faisalabad are 120 km apart and do not: nobody should be asked to travel
// two hours to an emergency.
//
// The positions are city centres, as latitude and longitude. A city that is
// not in the list is only ever near itself.
const POSITIONS: Record<string, [lat: number, lon: number]> = {
  Karachi: [24.8607, 67.0011],
  Lahore: [31.5204, 74.3587],
  Islamabad: [33.6844, 73.0479],
  Rawalpindi: [33.5651, 73.0169],
  Faisalabad: [31.4504, 73.135],
  Multan: [30.1575, 71.5249],
  Peshawar: [34.0151, 71.5249],
  Quetta: [30.1798, 66.975],
  Hyderabad: [25.396, 68.3578],
  Gujranwala: [32.1877, 74.1945],
  Sialkot: [32.4945, 74.5229],
  Sargodha: [32.0836, 72.6711],
  Bahawalpur: [29.3956, 71.6836],
  Sukkur: [27.7052, 68.8574],
  Abbottabad: [34.1688, 73.2215],
  Mardan: [34.1989, 72.0231],
  Gujrat: [32.5731, 74.079],
};

export const KNOWN_CITIES = Object.keys(POSITIONS).sort();

/** The spelling used in the list above, whatever case the name was typed in. Null for a city we have no position for. */
export function knownCity(name: string): string | null {
  const wanted = name.trim().toLowerCase();
  return KNOWN_CITIES.find((city) => city.toLowerCase() === wanted) ?? null;
}

const EARTH_RADIUS_KM = 6371;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/**
 * The distance between two cities in kilometres, in a straight line over
 * the earth's surface (the haversine formula). Null when either city is
 * not in the list.
 */
export function distanceKm(from: string, to: string): number | null {
  const a = POSITIONS[knownCity(from) ?? ''];
  const b = POSITIONS[knownCity(to) ?? ''];
  if (!a || !b) return null;
  const dLat = radians(b[0] - a[0]);
  const dLon = radians(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a[0])) * Math.cos(radians(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

export interface NearbyCity {
  city: string;
  /** 0 for the city itself. */
  km: number;
}

/** The city itself and every known city within `withinKm` of it, nearest first. */
export function nearbyCities(city: string, withinKm: number): NearbyCity[] {
  const own = knownCity(city) ?? city.trim();
  const others = KNOWN_CITIES.filter((other) => other !== own)
    .map((other) => ({ city: other, km: distanceKm(own, other) }))
    .filter((entry): entry is NearbyCity => entry.km !== null && entry.km <= withinKm)
    .map((entry) => ({ city: entry.city, km: Math.round(entry.km) }))
    .sort((x, y) => x.km - y.km);
  return [{ city: own, km: 0 }, ...others];
}
