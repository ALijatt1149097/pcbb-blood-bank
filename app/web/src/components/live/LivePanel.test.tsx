// Tests for the live map panel on an appeal's page. A stand-in answers for
// the API and for the device's location, and the street map itself is
// replaced by a plain list of pins (the real one needs a real browser).
// The rules are tested where they live: app/api/src/live.test.ts.
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveView } from '../../lib/live';
import { distanceText, secondsAgo } from '../../lib/live';
import { expectNoAxeFaults } from '../../test-helpers';
import { LivePanel } from './LivePanel';
import type { MapPin } from './pins';

vi.mock('./LiveMap', () => ({
  default: ({ pins }: { pins: MapPin[] }) => (
    <ul aria-label="map pins">
      {pins.map((pin) => (
        <li key={pin.key}>{`${pin.kind}: ${pin.label}`}</li>
      ))}
    </ul>
  ),
}));

const now = () => new Date().toISOString();
const hospital = { kind: 'HOSPITAL' as const, name: 'City General Hospital', address: 'Lahore', point: { latitude: 31.52, longitude: 74.35 }, approximate: true };
const centre = { kind: 'CENTRE' as const, name: 'PCBB Lahore Centre', address: '12 Jail Road', point: { latitude: 31.53, longitude: 74.36 }, approximate: true };
const partners = [
  { id: 'BYKEA', name: 'Bykea', vehicle: 'BIKE' as const, vehicleLabel: 'Motorbike', seats: 1 },
  { id: 'INDRIVE', name: 'inDrive', vehicle: 'CAR' as const, vehicleLabel: 'Car', seats: 3 },
];
const quotes = [
  { partner: 'BYKEA', distanceKm: 6.4, fareRupees: 210, minutes: 18 },
  { partner: 'INDRIVE', distanceKm: 6.4, fareRupees: 470, minutes: 24 },
];
const person = (label: string, kind: 'DONOR' | 'REQUESTER', over = {}) => ({
  key: `p-${label}`, kind, label, isMe: label === 'You', offerId: kind === 'DONOR' ? 'offer-1' : null,
  point: { latitude: 31.47, longitude: 74.27 }, accuracy: 15, updatedAt: now(), stale: false, ...over,
});
const view = (over: Partial<LiveView> = {}, me: Partial<LiveView['me']> = {}): LiveView => ({
  appeal: { id: 'a1', number: 'APL-2026-000010', hospitalName: 'City General Hospital', city: 'Lahore' },
  live: true,
  me: { role: 'DONOR', sharing: false, rideOk: false, canShare: true, offerId: 'offer-1', canBookRide: false, whyNoRide: 'Share your location first', rideOptions: [], ...me },
  places: [hospital, centre], people: [], rides: [], donors: [], partners,
  rules: { staleSeconds: 120, forgetMinutes: 30, ridePositionMinutes: 5 },
  ...over,
});

interface Call { method: string; path: string; body: Record<string, unknown> | null }
let calls: Call[];
let current: LiveView;
let watchers: ((fix: { coords: { latitude: number; longitude: number; accuracy: number } }) => void)[];
let failWith: number | null;

function setUp(first: LiveView) {
  current = first;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const path = String(url).replace('/api', '');
    calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (method === 'GET' && current === null) return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
    if (method === 'PUT') current = { ...current, me: { ...current.me, sharing: true }, people: [person('You', current.me.role === 'DONOR' ? 'DONOR' : 'REQUESTER')] };
    if (method === 'DELETE') current = { ...current, me: { ...current.me, sharing: false }, people: [] };
    return new Response(JSON.stringify(method === 'GET' ? current : { ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }));
  return render(
    <MemoryRouter>
      <LivePanel appealId="a1" />
    </MemoryRouter>,
  );
}
const sent = (method: string) => calls.filter((call) => call.method === method);

beforeEach(() => {
  calls = [];
  watchers = [];
  failWith = null;
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.stubGlobal('navigator', {
    ...navigator,
    geolocation: {
      watchPosition: vi.fn((ok, fail) => {
        if (failWith) fail({ code: failWith });
        else watchers.push(ok);
        return watchers.length;
      }),
      clearWatch: vi.fn(),
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('the small sums', () => {
  it('writes distances and ages in words', () => {
    expect(distanceText(0.84)).toBe('840 m');
    expect(distanceText(3.24)).toBe('3.2 km');
    expect(secondsAgo(new Date(Date.now() - 3000).toISOString())).toBe('just now');
    expect(secondsAgo(new Date(Date.now() - 42000).toISOString())).toBe('40 seconds ago');
    expect(secondsAgo(new Date(Date.now() - 180000).toISOString())).toBe('3 minutes ago');
  });
});

describe('opening the panel', () => {
  it('lists the places in words and loads no street map until asked', async () => {
    const { container } = setUp(view());
    const list = await screen.findByRole('list', { name: 'Who is where' });
    expect(within(list).getByText('City General Hospital')).toBeInTheDocument();
    expect(within(list).getByText('PCBB Lahore Centre')).toBeInTheDocument();
    expect(screen.getByText('Nobody is sharing a location yet.')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'map pins' })).not.toBeInTheDocument();
    expect(screen.getByText(/OpenStreetMap sees your internet address/)).toBeInTheDocument();
    await expectNoAxeFaults(container);
  });

  it('shows the street map after "Show the street map", and remembers the choice', async () => {
    setUp(view({ people: [person('Kiran Farooq', 'DONOR')] }, { role: 'OWNER', offerId: null }));
    await userEvent.click(await screen.findByRole('button', { name: 'Show the street map' }));
    const pins = await screen.findByRole('list', { name: 'map pins' });
    expect(within(pins).getByText('hospital: City General Hospital')).toBeInTheDocument();
    expect(within(pins).getByText('donor: Kiran Farooq')).toBeInTheDocument();
    expect(window.localStorage.getItem('pcbb.streetMapOk')).toBe('yes');
  });

  it('disappears when the person is not part of the appeal, or the appeal is over', async () => {
    const { container, unmount } = setUp(null as unknown as LiveView);
    await waitFor(() => expect(sent('GET').length).toBeGreaterThan(0));
    expect(container).toBeEmptyDOMElement();
    unmount();
    const second = setUp(view({ live: false }));
    await waitFor(() => expect(sent('GET').length).toBeGreaterThan(1));
    expect(second.container).toBeEmptyDOMElement();
  });

  it('says how far each person is from the hospital, and when a position has gone quiet', async () => {
    setUp(view({ people: [person('Kiran Farooq', 'DONOR', { stale: true, updatedAt: new Date(Date.now() - 300000).toISOString() })] }, { role: 'OWNER' }));
    expect(await screen.findByText(/9\.\d km from the hospital, last seen 5 minutes ago/)).toBeInTheDocument();
  });
});

describe('sharing a location', () => {
  it('sends nothing and does not ask the device before the person agrees', async () => {
    setUp(view());
    await userEvent.click(await screen.findByRole('button', { name: 'Share my location' }));
    expect(screen.getByRole('heading', { name: 'Before you share your location' })).toBeInTheDocument();
    expect(screen.getByText(/Only your latest position is kept/)).toBeInTheDocument();
    expect(screen.getByText(/after 30 minutes without news/)).toBeInTheDocument();
    expect(navigator.geolocation.watchPosition).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(navigator.geolocation.watchPosition).not.toHaveBeenCalled();
    expect(sent('PUT')).toHaveLength(0);
  });

  it('sends the position with the consent and the donor’s choice about rides', async () => {
    setUp(view());
    await userEvent.click(await screen.findByRole('button', { name: 'Share my location' }));
    expect(screen.getByRole('checkbox', { name: /may send a ride to where I am/ })).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Agree and share' }));
    watchers[0]!({ coords: { latitude: 31.47, longitude: 74.27, accuracy: 12 } });
    await waitFor(() => expect(sent('PUT')).toHaveLength(1));
    expect(sent('PUT')[0]).toMatchObject({ path: '/live/appeals/a1/me', body: { latitude: 31.47, longitude: 74.27, accuracy: 12, consent: true, rideOk: true } });
    expect(await screen.findByText('You are sharing your location')).toBeInTheDocument();
  });

  it('lets a donor say no to rides', async () => {
    setUp(view());
    await userEvent.click(await screen.findByRole('button', { name: 'Share my location' }));
    await userEvent.click(screen.getByRole('checkbox', { name: /may send a ride/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Agree and share' }));
    watchers[0]!({ coords: { latitude: 31.47, longitude: 74.27, accuracy: 12 } });
    await waitFor(() => expect(sent('PUT')[0]?.body).toMatchObject({ rideOk: false }));
  });

  it('does not offer the ride choice to the person who asked', async () => {
    setUp(view({}, { role: 'OWNER', offerId: null }));
    await userEvent.click(await screen.findByRole('button', { name: 'Share my location' }));
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByText(/shown to the donors who offered to give/)).toBeInTheDocument();
  });

  it('stops: tells the server to delete the position', async () => {
    setUp(view());
    await userEvent.click(await screen.findByRole('button', { name: 'Share my location' }));
    await userEvent.click(screen.getByRole('button', { name: 'Agree and share' }));
    watchers[0]!({ coords: { latitude: 31.47, longitude: 74.27, accuracy: 12 } });
    await userEvent.click(await screen.findByRole('button', { name: 'Stop sharing' }));
    await waitFor(() => expect(sent('DELETE')).toHaveLength(1));
    expect(navigator.geolocation.clearWatch).toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: 'Share my location' })).toBeInTheDocument();
  });

  it('explains what to do when the browser refuses the location', async () => {
    failWith = 1;
    setUp(view());
    await userEvent.click(await screen.findByRole('button', { name: 'Share my location' }));
    await userEvent.click(screen.getByRole('button', { name: 'Agree and share' }));
    expect(await screen.findByText(/did not allow this site to read your location/)).toBeInTheDocument();
    expect(sent('PUT')).toHaveLength(0);
  });

  it('gives blood bank staff no way to share', async () => {
    setUp(view({ people: [person('Kiran Farooq', 'DONOR')] }, { role: 'STAFF', canShare: false, offerId: null }));
    await screen.findByRole('list', { name: 'Who is where' });
    expect(screen.queryByRole('button', { name: 'Share my location' })).not.toBeInTheDocument();
  });
});

describe('rides', () => {
  const donorRow = { offerId: 'offer-1', name: 'Kiran Farooq', sharing: true, rideOk: true, canSendRide: true, whyNot: null, rideOptions: quotes };

  it('lets the person who asked send a ride for a donor who allowed it', async () => {
    setUp(view({ donors: [donorRow], people: [person('Kiran Farooq', 'DONOR')] }, { role: 'OWNER', offerId: null }));
    expect(await screen.findByRole('heading', { name: 'Send a ride for a donor' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Bykea, motorbike, 6.4 km, about 18 minutes, Rs 210 paid by PCBB/ })).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: /inDrive/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Send the ride for Kiran Farooq' }));
    await waitFor(() => expect(sent('POST')).toHaveLength(1));
    expect(sent('POST')[0]).toMatchObject({ path: '/live/appeals/a1/offers/offer-1/ride', body: { partner: 'INDRIVE' } });
    expect(screen.getByText(/The ride companies are simulated/)).toBeInTheDocument();
  });

  it('says why a ride cannot be sent', async () => {
    setUp(view({ donors: [{ ...donorRow, canSendRide: false, rideOk: false, whyNot: 'This donor has not allowed a ride to be sent', rideOptions: [] }] }, { role: 'OWNER', offerId: null }));
    expect(await screen.findByText('This donor has not allowed a ride to be sent.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Send the ride/ })).not.toBeInTheDocument();
  });

  it('shows a ride under way with its driver, and cancels it', async () => {
    const ride = {
      id: 'ride-1', number: 'RIDE-2026-000070', offerId: 'offer-1', donorName: 'Kiran Farooq', partner: { id: 'BYKEA', name: 'Bykea', vehicleLabel: 'Motorbike' },
      status: 'DRIVER_ASSIGNED' as const, driver: { name: 'Naveed Ahmed', vehicle: 'Suzuki GD 110, grey', plate: 'HLF-8147' },
      driverPoint: { latitude: 31.48, longitude: 74.28 }, fareRupees: 320, distanceKm: 11.4, bookedByMe: true, can: { cancel: true },
    };
    setUp(view({ donors: [{ ...donorRow, canSendRide: false, whyNot: 'A ride is already on its way', rideOptions: [] }], rides: [ride] }, { role: 'OWNER', offerId: null }));
    expect(await screen.findByText(/Naveed Ahmed, Suzuki GD 110, grey, HLF-8147/)).toBeInTheDocument();
    expect(screen.getByText('Bykea driver')).toBeInTheDocument();
    // The donor is not offered a second ride while one is on its way.
    expect(screen.queryByRole('heading', { name: 'Send a ride for a donor' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel the ride for Kiran Farooq' }));
    await waitFor(() => expect(sent('POST')[0]?.path).toBe('/live/appeals/a1/rides/ride-1/cancel'));
  });

  it('lets a donor who is sharing book their own ride to the hospital', async () => {
    setUp(view({ people: [person('You', 'DONOR')] }, { sharing: true, canBookRide: true, whyNoRide: null, rideOptions: quotes }));
    expect(await screen.findByRole('heading', { name: 'A free ride to the hospital' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Book my ride' }));
    await waitFor(() => expect(sent('POST')[0]).toMatchObject({ path: '/live/appeals/a1/offers/offer-1/ride', body: { partner: 'BYKEA' } }));
  });
});
