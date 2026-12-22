// The map: where the PCBB centres, the hospitals and the coming blood drives
// are, and how much blood each centre has.
//
// It is open to everyone. A visitor or a donor is told whether a centre has
// enough, little or none of a blood group. Staff are also given the number
// of bags. The server decides which (see app/api/src/routes/map.ts).
//
// Places are known by their city, so everything in one city shares a marker.
// Pressing a marker lists what is there. The list beside the map holds the
// same places as text, nearest first once the reader says where they are.
import { msg, rich, t } from '../lib/i18n';
import { ltr } from '../lib/compatibility';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarHeart, Check, Droplet, Hospital, LocateFixed, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import type { StockLevel } from '../api';
import { PlaceMap, type MapMarker } from '../components/map/PlaceMap';
import { OpenTitle } from '../components/OpenPages';
import { FilterLinks } from '../components/supply';
import { Alert, BloodBadge, Button, Select } from '../components/ui';
import { distanceKm, formatKm, type Point } from '../lib/geo';
import { useLoad } from '../lib/hooks';
import { formatDay, placesText, type DrivePublic, type MapCentre, type PlacesMapData } from '../lib/outreach';

const KINDS = ['all', 'centres', 'hospitals', 'drives'] as const;
type Kind = (typeof KINDS)[number];

const LEVELS: Record<StockLevel, { label: string; icon: LucideIcon; look: string }> = {
  OK: { label: msg('enough'), icon: Check, look: 'bg-green-100 text-green-900' },
  LOW: { label: msg('low'), icon: TriangleAlert, look: 'bg-amber-100 text-amber-950' },
  OUT: { label: msg('none'), icon: X, look: 'bg-red-100 text-red-900' },
};

/** The eight blood groups at one centre: a mark for the level, and the number of bags for staff. */
function CentreStock({ centre }: { centre: MapCentre }) {
  return (
    <ul className="mt-3 grid grid-cols-4 gap-1.5 sm:grid-cols-8" dir="ltr" aria-label={t('Blood in stock at {name}', { name: centre.name })}>
      {centre.stock.map((group) => {
        const level = LEVELS[group.level];
        const Icon = level.icon;
        return (
          <li key={group.bloodGroup} className={`flex flex-col items-center rounded-lg px-1 py-1.5 text-center ${level.look}`}>
            <span className="text-sm font-bold">{group.bloodGroup}</span>
            {group.available === undefined ? (
              <Icon className="mt-0.5 h-4 w-4" aria-hidden="true" />
            ) : (
              <span className="flex items-center gap-0.5 text-sm font-semibold tabular-nums">
                <Icon className="h-3 w-3" aria-hidden="true" />
                {group.available}
              </span>
            )}
            <span className="sr-only">{group.available === undefined ? t(level.label) : `${group.available === 1 ? t('bag') : t('bags')}, ${t(level.label)}`}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** Everything in one city. */
interface CityPlaces extends Point {
  city: string;
  centres: MapCentre[];
  hospitals: PlacesMapData['hospitals'];
  drives: DrivePublic[];
  /** From where the reader is, when they have said. */
  km: number | null;
}

function byCity(data: PlacesMapData, kind: Kind, origin: Point | null): CityPlaces[] {
  const cities = new Map<string, CityPlaces>();
  const at = (city: string, point: Point): CityPlaces => {
    let entry = cities.get(city);
    if (!entry) {
      entry = { city, latitude: point.latitude, longitude: point.longitude, centres: [], hospitals: [], drives: [], km: origin ? distanceKm(origin, point) : null };
      cities.set(city, entry);
    }
    return entry;
  };
  if (kind === 'all' || kind === 'centres') for (const centre of data.centres) at(centre.city, centre).centres.push(centre);
  if (kind === 'all' || kind === 'hospitals') for (const hospital of data.hospitals) at(hospital.city, hospital).hospitals.push(hospital);
  if (kind === 'all' || kind === 'drives') {
    for (const drive of data.drives) {
      if (drive.latitude !== null && drive.longitude !== null) at(drive.city, { latitude: drive.latitude, longitude: drive.longitude }).drives.push(drive);
    }
  }
  const list = [...cities.values()];
  // Nearest first once we know where the reader is. Until then, the order the server gave.
  return origin ? list.sort((a, b) => (a.km ?? 0) - (b.km ?? 0)) : list;
}


/** What a city's marker says to a screen reader: "blood centre, 2 hospitals, 1 blood drive". */
function inWords(place: CityPlaces): string {
  return [
    place.centres.length > 0 ? t('blood centre') : '',
    place.hospitals.length > 0 ? (place.hospitals.length === 1 ? t('1 hospital') : t('{n} hospitals', { n: place.hospitals.length })) : '',
    place.drives.length > 0 ? (place.drives.length === 1 ? t('1 blood drive') : t('{n} blood drives', { n: place.drives.length })) : '',
  ]
    .filter(Boolean)
    .join(', ');
}

const HERE = 'here';
const TOGETHER_KM = 40;
/** Joins the names of cities that share a marker into the marker's id. */
const JOIN = ' + ';

export function PlacesMap() {
  const { data, error } = useLoad<PlacesMapData>('/map');
  const [kind, setKind] = useState<Kind>('all');
  const [from, setFrom] = useState('');
  const [here, setHere] = useState<Point | null>(null);
  const [locating, setLocating] = useState<'' | 'asking' | 'refused'>('');
  const [selected, setSelected] = useState<string | null>(null);

  const origin: Point | null = useMemo(() => {
    if (from === HERE) return here;
    return data?.cities.find((city) => city.name === from) ?? null;
  }, [data, from, here]);

  const places = useMemo(() => (data ? byCity(data, kind, origin) : []), [data, kind, origin]);

  const markers: MapMarker[] = useMemo(() => {
    // Cities closer together than this share a marker: Islamabad and Rawalpindi
    // are 15 km apart, which is one spot on a map of the whole country.
    const clusters: CityPlaces[][] = [];
    for (const place of places) {
      const near = clusters.find((cluster) => distanceKm(cluster[0]!, place) < TOGETHER_KM);
      if (near) near.push(place);
      else clusters.push([place]);
    }
    const list: MapMarker[] = clusters.map((cluster) => {
      const sum = (pick: (place: CityPlaces) => number) => cluster.reduce((total, place) => total + pick(place), 0);
      const centres = sum((place) => place.centres.length);
      const hospitals = sum((place) => place.hospitals.length);
      const total = centres + hospitals + sum((place) => place.drives.length);
      return {
        id: cluster.map((place) => place.city).join(JOIN),
        latitude: sum((place) => place.latitude) / cluster.length,
        longitude: sum((place) => place.longitude) / cluster.length,
        label: cluster.map((place) => place.city).join(t(' and ')),
        detail: cluster.map(inWords).join(', '),
        // Each kind of place has its own shape and colour. A city with a centre shows the centre.
        icon: centres > 0 ? Droplet : hospitals > 0 ? Hospital : CalendarHeart,
        tone: centres > 0 ? 'red' : hospitals > 0 ? 'blue' : 'amber',
        badge: total > 1 ? String(total) : undefined,
      };
    });
    // Where the reader is, unless that is a city already on the map.
    if (origin && !places.some((place) => place.km !== null && place.km < 1)) {
      list.push({ id: HERE, latitude: origin.latitude, longitude: origin.longitude, label: from === HERE ? t('You') : from, detail: t('where you are'), icon: LocateFixed, tone: 'slate' });
    }
    return list;
  }, [places, origin, from]);

  function useMyLocation() {
    if (!('geolocation' in navigator)) {
      setLocating('refused');
      return;
    }
    setLocating('asking');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        // Used here, in this browser, to work out distances. It is not sent to PCBB.
        setHere({ latitude: position.coords.latitude, longitude: position.coords.longitude });
        setFrom(HERE);
        setLocating('');
      },
      () => setLocating('refused'),
      { maximumAge: 600_000, timeout: 10_000 },
    );
  }

  if (error) return <Alert>{error}</Alert>;
  if (!data) return <p className="text-slate-600">{t('Loading the map…')}</p>;

  const nearestCentre = origin ? places.find((place) => place.centres.length > 0) : undefined;
  const selectedCities = selected ? selected.split(JOIN) : null;
  const shown = selectedCities ? places.filter((place) => selectedCities.includes(place.city)) : places;
  const markerOf = (city: string | undefined) => markers.find((marker) => marker.id.split(JOIN).includes(city ?? ''))?.id;
  const originId = markers.some((marker) => marker.id === HERE) ? HERE : markerOf(places[0]?.city);
  const nearestId = markerOf(nearestCentre?.city);

  return (
    <>
      <OpenTitle
        title={t('Find a blood centre')}
        tabTitle={t('Map')}
        intro={
          data.counts
            ? t('Every PCBB centre with the bags it holds, the hospitals PCBB supplies, and the coming blood drives.')
            : t('Every PCBB centre with how much blood it has, the hospitals PCBB supplies, and the coming blood drives.')
        }
      />

      {data.mostNeeded.length > 0 && (
        <p className="mb-6 flex flex-wrap items-center gap-x-2 gap-y-1.5 border-s-4 border-brand-600 py-1 ps-4 text-slate-800">
          <strong className="font-semibold">{t('Most needed now:')}</strong>
          {data.mostNeeded.map((group) => (
            <BloodBadge key={group} group={group} />
          ))}
          <Link to="/drives" className="font-medium text-blue-800 underline">
            {t('Give at a blood drive')}
          </Link>
        </p>
      )}

      <div className="mb-6 flex flex-wrap items-end gap-x-4 gap-y-3">
        <div className="w-full max-w-xs">
          <Select
            id="map-from"
            label={t('Where are you?')}
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
              setSelected(null);
            }}
          >
            <option value="">{t('Choose your city')}</option>
            {here && <option value={HERE}>{t('My location')}</option>}
            {data.cities.map((city) => (
              <option key={city.name} value={city.name}>
                {city.name}
              </option>
            ))}
          </Select>
        </div>
        <Button type="button" variant="secondary" onClick={useMyLocation} disabled={locating === 'asking'}>
          <LocateFixed className="h-4 w-4" aria-hidden="true" />
          {locating === 'asking' ? t('Finding you…') : t('Use my location')}
        </Button>
        <FilterLinks
          label={t('What to show')}
          options={[
            { value: 'all', label: t('Everything') },
            { value: 'centres', label: t('Centres'), count: data.centres.length },
            { value: 'hospitals', label: t('Hospitals'), count: data.hospitals.length },
            { value: 'drives', label: t('Drives'), count: data.drives.length },
          ]}
          current={kind}
          onChange={(value) => {
            setKind(value);
            setSelected(null);
          }}
        />
      </div>
      <p className="mb-4 text-sm text-slate-700" role="status">
        {locating === 'refused' && `${t('Your browser did not share a location. Choose your city instead.')} `}
        {from === HERE && `${t('Your location is used in this browser to work out distances. It is not sent to PCBB.')} `}
        {nearestCentre && nearestCentre.km !== null && (
          rich(nearestCentre.km >= 1 ? 'Your nearest centre is {name}, about {km} away.' : 'Your nearest centre is {name}, in your city.', {
            name: <strong className="font-semibold"><bdi>{nearestCentre.centres[0]!.name}</bdi></strong>,
            km: <bdi dir="ltr">{formatKm(nearestCentre.km)}</bdi>,
          })
        )}
      </p>

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div className="lg:sticky lg:top-24">
          <PlaceMap
            label={t('Map of Pakistan with PCBB centres, hospitals and blood drives')}
            markers={markers}
            lines={originId && nearestId && originId !== nearestId ? [{ from: originId, to: nearestId }] : []}
            selectedId={selected}
            onSelect={(id) => setSelected(id === HERE || id === selected ? null : id)}
          />
          <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-700" aria-label={t('What the markers mean')}>
            {(
              [
                [Droplet, 'bg-brand-600', msg('PCBB centre')],
                [Hospital, 'bg-blue-700', msg('Hospital')],
                [CalendarHeart, 'bg-amber-700', msg('Blood drive')],
              ] as const
            ).map(([Icon, colour, label]) => (
              <li key={label} className="flex items-center gap-1.5">
                <span className={`grid h-5 w-5 place-items-center rounded-full text-white ${colour}`}>
                  <Icon className="h-3 w-3" aria-hidden="true" />
                </span>
                {t(label)}
              </li>
            ))}
            <li>{t('A number counts the places in that city.')}</li>
          </ul>
          <p className="mt-2 text-sm text-slate-600">{t('Places are shown at the centre of their city. The map has no streets.')}</p>
        </div>

        <section aria-labelledby="places-title">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="places-title" className="text-lg font-semibold">
              {selectedCities ? t('In {cities}', { cities: ltr(selectedCities.join(' + ')) }) : origin ? t('Nearest first') : t('All places')}
            </h2>
            {selected && (
              <button type="button" className="min-h-11 font-medium text-blue-800 underline" onClick={() => setSelected(null)}>
                {t('Show every city')}
              </button>
            )}
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-700">
            <span>{t('Stock at a centre:')}</span>
            {(Object.keys(LEVELS) as StockLevel[]).map((level) => {
              const Icon = LEVELS[level].icon;
              return (
                <span key={level} className="inline-flex items-center gap-1">
                  <span className={`grid h-5 w-5 place-items-center rounded ${LEVELS[level].look}`}>
                    <Icon className="h-3 w-3" aria-hidden="true" />
                  </span>
                  {level === 'OK' ? t('enough') : level === 'LOW' ? t('low (under {n} bags)', { n: data.lowBelow }) : t('none')}
                </span>
              );
            })}
          </p>

          {shown.length === 0 && <p className="mt-6 text-slate-700">{t('Nothing of this kind to show.')}</p>}
          <ul className="mt-4 divide-y divide-slate-200 border-y border-slate-200">
            {shown.map((place) => (
              <li key={place.city} className="py-5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                  <h3 className="font-display text-xl font-bold tracking-tight text-slate-950"><bdi>{place.city}</bdi></h3>
                  {place.km !== null && <span className="text-sm text-slate-700">{place.km < 1 ? t('Your city') : t('About {km} away', { km: ltr(formatKm(place.km)) })}</span>}
                </div>

                {place.centres.map((centre) => (
                  <div key={centre.id} className="mt-3">
                    <p className="flex flex-wrap items-center gap-x-2 font-semibold text-slate-900">
                      <Droplet className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
                      <bdi>{centre.name}</bdi>
                      {centre.main && <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-800">{t('Main bank and lab')}</span>}
                      {centre.total !== undefined && <span className="font-normal text-slate-700">{centre.total === 1 ? t('1 usable bag') : t('{n} usable bags', { n: centre.total })}</span>}
                    </p>
                    <p className="text-sm text-slate-700"><bdi>{centre.address}</bdi></p>
                    <CentreStock centre={centre} />
                  </div>
                ))}

                {place.hospitals.length > 0 && (
                  <ul className="mt-3 space-y-1">
                    {place.hospitals.map((hospital) => (
                      <li key={hospital.name} className="flex items-center gap-2 text-slate-900">
                        <Hospital className="h-4 w-4 shrink-0 text-blue-800" aria-hidden="true" />
                        <bdi>{hospital.name}</bdi>
                        <span className="text-sm text-slate-600">{t('hospital')}</span>
                      </li>
                    ))}
                  </ul>
                )}

                {place.drives.length > 0 && (
                  <ul className="mt-3 space-y-1">
                    {place.drives.map((drive) => (
                      <li key={drive.id} className="flex flex-wrap items-center gap-x-2 text-slate-900">
                        <CalendarHeart className="h-4 w-4 shrink-0 text-amber-800" aria-hidden="true" />
                        <Link to={`/drives/${drive.id}`} className="font-medium text-blue-800 underline">
                          {t('Blood drive at {name}', { name: ltr(drive.organisation) })}
                        </Link>
                        <span className="text-sm text-slate-700">
                          {formatDay(drive.day)}, {placesText(drive).toLowerCase()}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          {!data.counts && (
            <p className="mt-4 text-sm text-slate-600">
              {t('Levels are for whole blood that is tested and in date. Hospitals order through their own PCBB account, and PCBB does not track the blood a hospital holds.')}
            </p>
          )}
        </section>
      </div>
    </>
  );
}
