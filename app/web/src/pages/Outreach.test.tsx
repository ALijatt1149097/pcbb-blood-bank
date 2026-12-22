// Tests for the map, the blood drives and the shortage forecast, as drawn
// by the web app against a stand-in for the API.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { User } from '../api';
import type { DrivePublic, DriveView, Forecast, ForecastGroup, PlacesMapData } from '../lib/outreach';
import { donor, expectNoAxeFaults, renderAt } from '../test-helpers';

const bank: User = { id: 'u2', email: 'bank@pcbb.test', fullName: 'Demo Bank Staff', role: 'BANK_STAFF', hospital: null, nadraVerified: false };

const drive: DrivePublic = {
  id: 'd1', number: 'DRV-2026-0002', organisation: 'Ravi Valley University', organisationType: 'UNIVERSITY', city: 'Lahore',
  venue: 'Main auditorium foyer', day: '2099-01-10', startTime: '09:00', endTime: '16:00', status: 'APPROVED', capacity: 40, signedUp: 24,
  placesLeft: 16, open: true, centre: { id: 'LHE', name: 'PCBB Lahore Centre', city: 'Lahore' }, latitude: 31.52, longitude: 74.36,
};
const fullDrive: DrivePublic = { ...drive, id: 'd2', number: 'DRV-2026-0005', organisation: 'Hillside School Old Students', city: 'Quetta', capacity: 8, signedUp: 8, placesLeft: 0, open: false };
const noButtons = { approve: false, decline: false, cancel: false, complete: false, markAttendance: false, signUp: false, cancelSignup: false };
const view = (extra: Partial<DriveView> = {}): DriveView => ({ ...drive, viewer: 'public', isHost: false, mySignup: null, eligibility: null, can: noButtons, ...extra });

const stock = (level: 'OK' | 'LOW' | 'OUT', available?: number) =>
  ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bloodGroup) => ({ bloodGroup, level, ...(available === undefined ? {} : { available }) }));
const map = (counts: boolean): PlacesMapData => ({
  today: '2026-12-22', lowBelow: 3, mostNeeded: ['AB-', 'O-'], counts,
  cities: [
    { name: 'Lahore', latitude: 31.52, longitude: 74.36 },
    { name: 'Karachi', latitude: 24.86, longitude: 67.0 },
    { name: 'Gilgit', latitude: 35.92, longitude: 74.31 },
  ],
  centres: [
    { id: 'KHI', name: 'PCBB Karachi Centre', city: 'Karachi', address: 'Plot 14, Saddar', main: false, latitude: 24.86, longitude: 67.0, stock: stock('LOW', counts ? 2 : undefined), ...(counts ? { total: 16 } : {}) },
    { id: 'LHE', name: 'PCBB Lahore Centre', city: 'Lahore', address: '22 Canal Road', main: false, latitude: 31.52, longitude: 74.36, stock: stock('OK', counts ? 6 : undefined), ...(counts ? { total: 48 } : {}) },
  ],
  hospitals: [{ name: 'City General Hospital', city: 'Lahore', latitude: 31.52, longitude: 74.36 }],
  drives: [drive],
});

const group = (bloodGroup: string, extra: Partial<ForecastGroup>): ForecastGroup => ({
  bloodGroup, available: 20, awaitingTests: 0, dailyUse: 0.5, dailyIncoming: 0.5, pendingBags: 0, fromDrives: 0, expiring: 0, shortfall: 0, status: 'OK',
  lowIn: null, lowOn: null, outIn: null, outOn: null, recoversIn: null, recoversOn: null, endStock: 20, donorsReady: 3,
  points: Array.from({ length: 15 }, (_, n) => ({ day: `2026-12-${String(22 + n).padStart(2, '0')}`.replace(/12-3[2-9]/, '12-31'), stock: 20 })), ...extra,
});
const forecast: Forecast = {
  today: '2026-12-22',
  rules: { horizonDays: 14, lookbackDays: 28, warningDays: 7, lowStockUnits: 5, passRate: 0.95, driveShowRate: 0.8, shelfLifeDays: 35 },
  groups: [group('A+', { status: 'WARNING', available: 12, lowIn: 3, lowOn: '2026-12-25', endStock: 1 }), group('O+', {}), group('O-', { status: 'LOW', available: 4, lowIn: 0, recoversIn: 4 })],
  drives: [{ id: 'd1', number: 'DRV-2026-0002', organisation: 'Ravi Valley University', city: 'Lahore', day: '2026-12-25', signedUp: 24, expectedBags: 18.2 }],
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Stands in for the API. `answers` maps "METHOD /api/path" (GET when no method is given) to what comes back. */
function api(user: User | null, answers: Record<string, unknown>) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const key = `${init?.method && init.method !== 'GET' ? `${init.method} ` : ''}${String(input)}`;
    calls.push(key);
    if (key === '/api/auth/session') return json({ user });
    if (key in answers) return json(answers[key]);
    return json({ error: 'Not found' }, 404);
  });
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('the map', () => {
  it('shows a visitor every place with stock levels and no numbers of bags', async () => {
    api(null, { '/api/map': map(false) });
    const { container } = renderAt('/map');
    expect(await screen.findByRole('heading', { level: 1, name: 'Find a blood centre' })).toBeInTheDocument();
    const lahore = screen.getByRole('list', { name: 'Blood in stock at PCBB Lahore Centre' });
    expect(within(lahore).getAllByText('enough')).toHaveLength(8);
    expect(screen.queryByText(/usable bags/)).toBeNull();
    expect(screen.getByText('City General Hospital')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Blood drive at Ravi Valley University' })).toHaveAttribute('href', '/drives/d1');
    // A visitor gets the public frame, with the way to sign in.
    expect(screen.getAllByRole('link', { name: 'Sign in' }).length).toBeGreaterThan(0);
    await expectNoAxeFaults(container);
  });

  it('gives staff the numbers of bags', async () => {
    api(bank, { '/api/map': map(true) });
    renderAt('/map');
    expect(await screen.findByText('48 usable bags')).toBeInTheDocument();
  });

  it('lists one city when its marker is pressed, and sorts by distance from the chosen city', async () => {
    api(null, { '/api/map': map(false) });
    renderAt('/map');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /^Karachi: blood centre/ }));
    expect(screen.getByRole('heading', { level: 2, name: 'In Karachi' })).toBeInTheDocument();
    expect(screen.queryByText('PCBB Lahore Centre')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show every city' }));

    await user.selectOptions(screen.getByLabelText('Where are you?'), 'Gilgit');
    expect(screen.getByRole('heading', { level: 2, name: 'Nearest first' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Lahore', 'Karachi']);
    expect(screen.getByRole('status')).toHaveTextContent('Your nearest centre is PCBB Lahore Centre');
  });
});

describe('blood drives', () => {
  it('lists the coming drives for a visitor, with places left', async () => {
    api(null, { '/api/drives/public': { today: '2026-12-22', rules: { minDaysAhead: 7, maxDaysAhead: 120, minDonors: 10, maxDonors: 500, earliest: '08:00', latest: '20:00', minHours: 2, maxOpenProposals: 3 }, cities: ['Lahore', 'Quetta'], items: [drive, fullDrive] } });
    const { container } = renderAt('/drives');
    expect(await screen.findByRole('link', { name: 'Ravi Valley University' })).toHaveAttribute('href', '/drives/d1');
    expect(screen.getByText('16 places left')).toBeInTheDocument();
    expect(screen.getByText('Full')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Host a drive' })).toHaveAttribute('href', '/drives/host');
    await userEvent.setup().selectOptions(screen.getByLabelText('City'), 'Quetta');
    expect(screen.queryByRole('link', { name: 'Ravi Valley University' })).toBeNull();
    await expectNoAxeFaults(container);
  });

  it('asks a visitor to sign in before taking a place', async () => {
    api(null, { '/api/drives/d1': view() });
    renderAt('/drives/d1');
    expect(await screen.findByRole('link', { name: 'Sign in to take a place' })).toHaveAttribute('href', '/login');
    expect(screen.queryByRole('button', { name: 'Take a place' })).toBeNull();
  });

  it('lets a donor take a place and give it back', async () => {
    const calls = api(donor, {
      '/api/drives/d1': view({ eligibility: { eligible: true, reason: '' }, can: { ...noButtons, signUp: true } }),
      'POST /api/drives/d1/signup': view({ signedUp: 25, placesLeft: 15, mySignup: { id: 's1', status: 'SIGNED_UP' }, can: { ...noButtons, cancelSignup: true } }),
      'DELETE /api/drives/d1/signup': view({ eligibility: { eligible: true, reason: '' }, can: { ...noButtons, signUp: true } }),
    });
    const { container } = renderAt('/drives/d1');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Take a place' }));
    expect(await screen.findByText('You have a place at this drive.')).toBeInTheDocument();
    expect(screen.getByText('25 of 40 taken, 15 places left')).toBeInTheDocument();
    await expectNoAxeFaults(container);
    await user.click(screen.getByRole('button', { name: 'Give my place back' }));
    expect(await screen.findByRole('button', { name: 'Take a place' })).toBeInTheDocument();
    expect(calls).toContain('DELETE /api/drives/d1/signup');
  });

  it('tells a donor why they cannot give on the day, and shows no button', async () => {
    api(donor, { '/api/drives/d1': view({ eligibility: { eligible: false, reason: 'You gave blood less than 84 days before.' } }) });
    renderAt('/drives/d1');
    expect(await screen.findByText(/You gave blood less than 84 days before/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Take a place' })).toBeNull();
  });

  it('shows the blood bank only the buttons the server allows, and approves with a number of places', async () => {
    const proposal = view({
      status: 'PROPOSED', capacity: null, signedUp: 0, placesLeft: null, open: false, viewer: 'staff', expectedDonors: 40, notes: null, decisionNote: null,
      decidedAt: null, bagsCollected: null, createdAt: '2026-12-21T05:00:00Z', proposedBy: { fullName: 'Noman Farooq', email: 'donor@pcbb.test', role: 'DONOR', phone: '0300-0000000' },
      decidedBy: null, signups: [], can: { ...noButtons, approve: true, decline: true, cancel: true },
    });
    const sent: unknown[] = [];
    api(bank, { '/api/drives/d1': proposal, '/api/drives/options/centres': { centres: [{ id: 'LHE', name: 'PCBB Lahore Centre', city: 'Lahore' }] } });
    const plain = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/drives/d1/approve') {
        sent.push(JSON.parse(String(init?.body)));
        return json({ ...proposal, status: 'APPROVED', capacity: 30, placesLeft: 30, open: true, can: { ...noButtons, cancel: true } });
      }
      return plain(input, init);
    });
    renderAt('/drives/d1');
    const user = userEvent.setup();
    expect(await screen.findByText('0300-0000000')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close the drive' })).toBeNull();
    const places = screen.getByLabelText('Places for donors');
    await user.clear(places);
    await user.type(places, '30');
    await user.click(screen.getByRole('button', { name: 'Approve the drive' }));
    expect(await screen.findByText('The drive is approved and on the public list.')).toBeInTheDocument();
    expect(sent).toEqual([{ capacity: 30, centreId: 'LHE', note: null }]);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Approve the drive' })).toBeNull());
  });

  it('checks the host form before anything is sent', async () => {
    const calls = api(donor, { '/api/drives/public': { today: '2026-12-22', rules: { minDaysAhead: 7, maxDaysAhead: 120, minDonors: 10, maxDonors: 500, earliest: '08:00', latest: '20:00', minHours: 2, maxOpenProposals: 3 }, cities: ['Lahore'], items: [] } });
    renderAt('/drives/host');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Send the proposal' }));
    expect(screen.getByText('Enter the name of the organisation, at least 3 letters')).toBeInTheDocument();
    expect(screen.getByText('Enter a whole number from 10 to 500')).toBeInTheDocument();
    expect(screen.getByLabelText('Organisation')).toHaveFocus();
    expect(calls.some((call) => call.startsWith('POST'))).toBe(false);
  });

  it('sends a visitor who wants to host a drive to sign in', async () => {
    api(null, {});
    renderAt('/drives/host');
    expect(await screen.findByRole('heading', { name: /sign in/i })).toBeInTheDocument();
  });
});

describe('the shortage forecast', () => {
  it('names what needs attention, draws a chart per group worst first, and gives the numbers as a table', async () => {
    api(bank, { '/api/forecast': forecast });
    const { container } = renderAt('/forecast');
    expect(await screen.findByText('O- is low now. A+ is expected to run low within a week.')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['O-', 'A+', 'O+']);
    expect(screen.getAllByRole('slider')).toHaveLength(3);
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(4);
    expect(within(table).getByText('low from Fri 25 Dec 2026')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ravi Valley University' })).toHaveAttribute('href', '/drives/d1');
    await expectNoAxeFaults(container);
  });

  it('reads single days with the arrow keys', async () => {
    api(bank, { '/api/forecast': forecast });
    renderAt('/forecast');
    const chart = await screen.findByRole('slider', { name: /^A\+/ });
    chart.focus();
    await userEvent.setup().keyboard('{ArrowRight}{ArrowRight}');
    expect(chart).toHaveAttribute('aria-valuenow', '2');
    expect(chart).toHaveAttribute('aria-valuetext', 'Thu 24 Dec 2026: 20 bags');
  });

  it('is not shown to a donor', async () => {
    const calls = api(donor, {});
    renderAt('/forecast');
    await waitFor(() => expect(calls).toContain('/api/auth/session'));
    await waitFor(() => expect(screen.queryByText('Shortage forecast')).toBeNull());
    expect(calls).not.toContain('/api/forecast');
  });
});
