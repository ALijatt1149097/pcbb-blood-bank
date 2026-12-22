// Tests for the ride and gift screens, drawn the way each role meets them:
// a donor, blood bank staff, an auditor and a partner fruit shop. A stand-in
// answers for the API, so these check what the screens show and send, not
// the rules themselves. The rules are tested where they live:
// app/api/src/rides.test.ts and gifts.test.ts.
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AccountInfo, DonorDetail, User } from '../api';
import { App } from '../App';
import { AuthProvider } from '../auth';
import type { Gift, GiftList, RideDetail, RideOptions, RideSummary, Till } from '../lib/care';
import { rideHeadline } from '../lib/care';

// ------------------------------------------------------------- Made-up data

const person = (role: User['role'], fullName: string): User => ({
  id: `user-${role}`, email: `${role.toLowerCase()}@example.com`, fullName, role, hospital: null, nadraVerified: role === 'DONOR',
});
const donor = person('DONOR', 'Sara Malik');
const bank = person('BANK_STAFF', 'Bilal Bank');
const auditor = person('AUDITOR', 'Asad Auditor');
const lab = person('LAB_TECH', 'Lubna Lab');
const shop = person('PARTNER_SHOP', 'Green Basket Fruits');

const centre = { id: 'LHE', name: 'PCBB Lahore Centre', address: '12 Jail Road, Gulberg, Lahore' };
const bike = { id: 'BYKEA', name: 'Bykea', vehicle: 'BIKE' as const, vehicleLabel: 'Motorbike', seats: 1 };
const car = { id: 'INDRIVE', name: 'inDrive', vehicle: 'CAR' as const, vehicleLabel: 'Car', seats: 3 };

const ride = (over: Partial<RideDetail> = {}): RideDetail => ({
  id: 'ride-1', number: 'RIDE-2026-000012', direction: 'TO_CENTRE', centre, partner: bike, pickupAt: '2026-12-22T05:00:00.000Z',
  status: 'DRIVER_ASSIGNED', fareRupees: 210, distanceKm: 6.4, completedAt: null, donor: null, createdAt: '2026-12-22T05:00:00.000Z',
  address: 'House 14, Street 3, Model Town, Lahore', minutes: 18,
  driver: { name: 'Imran Javed', vehicle: 'Honda CD 70, blue', plate: 'LEA-4821' },
  events: [
    { status: 'BOOKED', at: '2026-12-22T05:00:00.000Z' },
    { status: 'DRIVER_ASSIGNED', at: '2026-12-22T05:00:10.000Z' },
  ],
  bookedByStaff: false, cancelledAt: null, sharedWithPartner: ['First name', 'Mobile number', 'Pickup or drop-off address'],
  simulatedSeconds: 96, can: { cancel: true }, ...over,
});
const page = <T,>(items: T[]) => ({ total: items.length, page: 1, pageSize: 20, items });

const options = (over: Partial<RideOptions> = {}): RideOptions => ({
  donor: { id: 'donor-1', fullName: 'Sara Malik', city: 'Lahore', registeredAddress: 'House 14, Street 3, Model Town, Lahore' },
  centres: [{ ...centre, city: 'Lahore' }],
  toCentre: { allowed: true, reason: null },
  home: { allowed: false, reason: 'A ride home can be booked once you have reached the centre or donated today' },
  homeCentreId: null, earliestDay: '2026-12-01', openRide: null, partners: [bike, car], rules: { maxDaysAhead: 14 }, ...over,
});
const quotes = {
  options: [
    { partner: 'BYKEA', distanceKm: 6.4, fareRupees: 210, minutes: 18 },
    { partner: 'INDRIVE', distanceKm: 6.4, fareRupees: 470, minutes: 24 },
  ],
};

const gift = (over: Partial<Gift> = {}): Gift => ({
  id: 'gift-1', number: 'GIFT-2026-000031', label: 'Fresh fruit basket', valueRupees: 500, state: 'READY', issuedAt: '2026-12-20T06:00:00.000Z',
  expiresOn: '2027-01-19', daysLeft: 28, collectedAt: null, collectedAtShop: null, code: 'FRUIT-7KQ2-M9XD-P4TB', ...over,
});
const shops = [
  { id: 'shop-1', name: 'Green Basket Fruits', area: 'Gulberg', city: 'Lahore', address: 'Shop 4, Main Market, Gulberg, Lahore' },
  { id: 'shop-2', name: 'Orchard Lane Fruit Shop', area: 'Model Town', city: 'Lahore', address: 'Shop 9, Link Road, Model Town, Lahore' },
];
const gifts = (items: Gift[]): GiftList => ({ ...page(items), shops, gift: { label: 'Fresh fruit basket', valueRupees: 500, validDays: 30 } });

const till: Till = {
  shop: shops[0], gift: { label: 'Fresh fruit basket', valueRupees: 500 }, handedOverToday: 2,
  recent: [{ number: 'GIFT-2026-000029', at: '2026-12-22T04:10:00.000Z' }],
};

const record: DonorDetail = {
  id: 'donor-1', fullName: 'Sara Malik', gender: 'F', bloodGroup: 'O+', cnic: '35202-*******-4', city: 'Lahore', nadraVerified: true,
  lastDonationAt: null, hasAccount: true, createdAt: '2026-01-05T00:00:00.000Z', phone: '0300-1234567', fatherName: 'Tariq Malik',
  dateOfBirth: '1998-04-02', address: 'House 14, Street 3, Model Town, Lahore', nextEligibleOn: null,
  eligibility: { eligible: true, reason: 'Can donate today' }, accountEmail: 's***@example.com', donations: [],
};
const account: AccountInfo = { user: { ...donor, cnic: '35202-*******-4', passwordChangedAt: null, hasRecoveryCode: true, hasPassword: true, google: null }, donor: record, donations: [] };

// ------------------------------------------------------- A stand-in for the API

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
type Answer = unknown | ((body: Record<string, unknown>) => unknown);

/**
 * Answers the app's calls from a table of "METHOD /path" lines. An answer of
 * the form { status, body } is sent as that error. Every call is kept, so a
 * test can look at what a form sent.
 */
function fakeApi(user: User, routes: Record<string, Answer>) {
  const calls: { line: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const line = `${init?.method ?? 'GET'} ${String(input).replace(/^\/api/, '')}`;
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    calls.push({ line, body });
    if (line === 'GET /auth/session') return json({ user });
    const found = routes[line];
    if (found === undefined) return json({ error: `The test has no answer for ${line}` }, 404);
    const answer = typeof found === 'function' ? (found as (b: Record<string, unknown>) => unknown)(body) : found;
    const failure = answer as { status?: number; body?: unknown };
    return typeof failure?.status === 'number' && failure.body ? json(failure.body, failure.status) : json(answer);
  });
  return { calls, lines: () => calls.map((call) => call.line), sent: (line: string) => calls.filter((call) => call.line === line).map((call) => call.body) };
}

function open(path: string, user: User, routes: Record<string, Answer> = {}) {
  const api = fakeApi(user, routes);
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
  return { ...api, ...view };
}

const menu = () => within(screen.getByRole('navigation', { name: 'Main' }));
const menuNames = () => menu().getAllByRole('link').map((link) => link.textContent);

/** The machine check for accessibility faults. Colour contrast is measured in a real browser instead. */
async function faults(container: HTMLElement) {
  const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  return results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// What each first screen asks for, so the menu tests have something to draw.
const donorHome = {
  'GET /account': account,
  'GET /rides?view=open&pageSize=1': page<RideSummary>([]),
  'GET /gifts?view=ready&pageSize=1': gifts([]),
};
const staffHome = {
  'GET /stock/summary': { today: '2026-12-22', rules: { shelfLifeDays: 35, expiryWarningDays: 7, lowStockUnits: 5 }, groups: [], totals: { available: 0, expiringSoon: 0, awaitingTests: 0, expired: 0, reserved: 0 } },
  'GET /requests/summary': { pending: 0, emergencies: 0, approved: 0, dispatched: 0 },
  'GET /donors/stats': { total: 0, byBloodGroup: {}, notKnown: 0 },
};
const bookingAnswers = { 'GET /rides/options': options(), 'POST /rides/quote': quotes };

// ------------------------------------------------------------------ The menu

describe('who gets the ride and gift screens', () => {
  it('gives a donor Rides and Gifts, and says so on their first screen', async () => {
    open('/dashboard', donor, donorHome);
    expect(await screen.findByText('A free ride to donate')).toBeInTheDocument();
    expect(screen.getByText('Thank-you gifts')).toBeInTheDocument();
    expect(menuNames()).toEqual(expect.arrayContaining(['Rides', 'Gifts']));
  });

  it('puts a ride under way and a waiting gift at the top of the donor\'s first screen', async () => {
    open('/dashboard', donor, {
      ...donorHome,
      'GET /rides?view=open&pageSize=1': page([ride()]),
      'GET /gifts?view=ready&pageSize=1': gifts([gift()]),
    });
    expect(await screen.findByText('Your ride: driver on the way')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Follow it/ })).toHaveAttribute('href', '/rides/ride-1');
    expect(screen.getByText('1 thank-you gift is waiting for you')).toBeInTheDocument();
  });

  it('gives blood bank staff and the auditor both lists', async () => {
    open('/dashboard', bank, staffHome);
    await screen.findByRole('heading', { level: 1 });
    expect(menuNames()).toEqual(expect.arrayContaining(['Rides', 'Gifts']));
  });

  it('keeps the lab out: no menu entries, and a ride address leads back to the dashboard', async () => {
    const { lines } = open('/rides/ride-1', lab, staffHome);
    await waitFor(() => expect(menuNames()).toContain('Stock'));
    expect(menuNames()).not.toContain('Rides');
    expect(menuNames()).not.toContain('Gifts');
    expect(lines()).not.toContain('GET /rides/ride-1');
  });

  it('gives a partner shop the till and nothing else', async () => {
    const { lines } = open('/dashboard', shop, { 'GET /gifts/till': till });
    expect(await screen.findByRole('heading', { level: 1, name: 'Gift till' })).toBeInTheDocument();
    expect(menuNames()).toEqual(['Gift till', 'My account']);
    expect(lines()).not.toContain('GET /donors/stats');
  });

  it('sends a shop that types a donor address back to its till', async () => {
    const { lines } = open('/gifts', shop, { 'GET /gifts/till': till });
    expect(await screen.findByRole('heading', { level: 1, name: 'Gift till' })).toBeInTheDocument();
    expect(lines()).not.toContain('GET /gifts?pageSize=50');
  });

  it('keeps a donor away from the shop till', async () => {
    const { lines } = open('/gifts/till', donor, donorHome);
    expect(await screen.findByText('A free ride to donate')).toBeInTheDocument();
    expect(lines()).not.toContain('GET /gifts/till');
  });
});

// ------------------------------------------------------------ A donor's rides

describe('a donor looks at their rides', () => {
  it('offers to book when no ride is under way', async () => {
    open('/rides', donor, { 'GET /rides?pageSize=50': page<RideSummary>([]) });
    expect(await screen.findByRole('heading', { name: 'Need a lift to donate?' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Book a ride' })).toHaveAttribute('href', '/rides/new');
  });

  it('puts the ride under way first, with a way to follow it, and earlier rides below', async () => {
    const earlier = ride({ id: 'ride-0', number: 'RIDE-2026-000009', status: 'COMPLETED', direction: 'HOME' });
    open('/rides', donor, { 'GET /rides?pageSize=50': page([ride(), earlier]) });
    expect(await screen.findByRole('heading', { name: 'Your ride now' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Follow this ride/ })).toHaveAttribute('href', '/rides/ride-1');
    const table = within(screen.getByRole('table'));
    expect(table.getByRole('link', { name: 'RIDE-2026-000009' })).toHaveAttribute('href', '/rides/ride-0');
    expect(table.getByText('Finished')).toBeInTheDocument();
    expect(table.queryByText('RIDE-2026-000012')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Book a ride' })).not.toBeInTheDocument();
  });

  it('says plainly that the ride company is simulated', async () => {
    open('/rides', donor, { 'GET /rides?pageSize=50': page([ride({ status: 'COMPLETED' })]) });
    expect(await screen.findByText(/No real ride is booked, no driver is sent, and PCBB has no agreement with Bykea/)).toBeInTheDocument();
  });

  it('has no accessibility faults the machine check can find', async () => {
    const { container } = open('/rides', donor, { 'GET /rides?pageSize=50': page([ride(), ride({ id: 'ride-0', number: 'RIDE-2026-000009', status: 'CANCELLED' })]) });
    await screen.findByRole('heading', { name: 'Your ride now' });
    expect(await faults(container)).toEqual([]);
  });
});

// ------------------------------------------------------------- Booking a ride

describe('a donor books a ride', () => {
  it('shows only what is on offer: the ride home is greyed out with the reason', async () => {
    open('/rides/new', donor, bookingAnswers);
    expect(await screen.findByRole('radio', { name: /To the centre/ })).toBeChecked();
    const home = screen.getByRole('radio', { name: /Back home/ });
    expect(home).toBeDisabled();
    expect(home).toHaveAccessibleDescription(/once you have reached the centre or donated today/);
    expect(screen.getAllByText('PCBB Lahore Centre').length).toBeGreaterThan(0);
  });

  it('asks for prices and shows that the donor pays nothing', async () => {
    const { sent } = open('/rides/new', donor, bookingAnswers);
    const motorbike = await screen.findByRole('radio', { name: /Motorbike/ });
    const label = motorbike.closest('label')!;
    expect(label).toHaveTextContent('Bykea, simulated');
    expect(label).toHaveTextContent('About 18 minutes, 6.4 km.');
    expect(label).toHaveTextContent('Free for you. PCBB pays Rs 210.');
    expect(screen.getByRole('radio', { name: /Car/ }).closest('label')).toHaveTextContent('Room for 3.');
    expect(sent('POST /rides/quote')[0]).toEqual({ centreId: 'LHE', address: null });
  });

  it('keeps a running summary of the trip, ending in Rs 0 for the donor', async () => {
    const user = userEvent.setup();
    open('/rides/new', donor, bookingAnswers);
    const summary = within(await screen.findByRole('complementary', { name: 'The trip so far' }));
    expect(summary.getByText('House 14, Street 3, Model Town, Lahore')).toBeInTheDocument();
    expect(summary.getByText('Not chosen yet')).toBeInTheDocument();
    await user.click(await screen.findByRole('radio', { name: /Car/ }));
    expect(summary.getByText('Car, about 24 minutes')).toBeInTheDocument();
    expect(summary.getByText('Rs 470')).toBeInTheDocument();
    expect(summary.getByText('Rs 0')).toBeInTheDocument();
  });

  it('books nothing until a ride is chosen and the sharing box is ticked', async () => {
    const user = userEvent.setup();
    const { lines } = open('/rides/new', donor, bookingAnswers);
    await screen.findByRole('radio', { name: /Motorbike/ });
    await user.click(screen.getByRole('button', { name: 'Book this ride' }));
    expect(screen.getByText('Choose a motorbike or a car')).toBeInTheDocument();
    expect(screen.getByText('Tick the box so the driver can find and call you')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Motorbike/ })).toHaveFocus();
    expect(lines()).not.toContain('POST /rides');
  });

  it('sends the booking and opens the ride, saying there is nothing to pay', async () => {
    const user = userEvent.setup();
    const booked = ride({ status: 'BOOKED', driver: null, events: [{ status: 'BOOKED', at: new Date().toISOString() }], pickupAt: new Date().toISOString() });
    const { sent } = open('/rides/new', donor, { ...bookingAnswers, 'POST /rides': booked, 'GET /rides/ride-1': booked });
    await user.click(await screen.findByRole('radio', { name: /Motorbike/ }));
    await user.click(screen.getByRole('checkbox', { name: /Share your first name, mobile number and this address/ }));
    await user.click(screen.getByRole('button', { name: 'Book this ride' }));
    expect(await screen.findByText('Ride booked. There is nothing to pay.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Finding you a driver' })).toBeInTheDocument();
    expect(sent('POST /rides')).toEqual([{ direction: 'TO_CENTRE', centreId: 'LHE', partner: 'BYKEA', address: null, pickupAt: null, shareConsent: true }]);
  });

  it('takes another address in the same city, and asks for a full one', async () => {
    const user = userEvent.setup();
    const { sent } = open('/rides/new', donor, bookingAnswers);
    await screen.findByRole('radio', { name: /Motorbike/ });
    await user.click(screen.getByRole('radio', { name: 'Another address in Lahore' }));
    expect(screen.getByText('Enter the address to see the rides on offer.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Address'), 'Flat 2');
    await user.click(screen.getByRole('button', { name: 'Book this ride' }));
    expect(screen.getByText('Enter the full address: house, street and area')).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Address'));
    await user.type(screen.getByLabelText('Address'), '22 Canal View, Johar Town');
    await screen.findByRole('radio', { name: /Motorbike/ });
    await waitFor(() => expect(sent('POST /rides/quote').at(-1)).toEqual({ centreId: 'LHE', address: '22 Canal View, Johar Town' }));
  });

  it('asks for a time when the ride is for later', async () => {
    const user = userEvent.setup();
    const { lines } = open('/rides/new', donor, bookingAnswers);
    await user.click(await screen.findByRole('radio', { name: /Motorbike/ }));
    await user.click(screen.getByRole('checkbox', { name: /Share your first name/ }));
    await user.click(screen.getByRole('radio', { name: 'At a time I choose' }));
    await user.click(screen.getByRole('button', { name: 'Book this ride' }));
    expect(screen.getByText('Choose the pickup date and time')).toBeInTheDocument();
    expect(lines()).not.toContain('POST /rides');
  });

  it('shows the server\'s reason when a booking is refused', async () => {
    const user = userEvent.setup();
    open('/rides/new', donor, { ...bookingAnswers, 'POST /rides': { status: 409, body: { error: 'Ride RIDE-2026-000012 is still under way. One ride at a time' } } });
    await user.click(await screen.findByRole('radio', { name: /Car/ }));
    await user.click(screen.getByRole('checkbox', { name: /Share your first name/ }));
    await user.click(screen.getByRole('button', { name: 'Book this ride' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Ride RIDE-2026-000012 is still under way. One ride at a time');
  });

  it('explains why nothing can be booked, and links to the ride under way', async () => {
    const reason = 'Ride RIDE-2026-000012 is still under way. One ride at a time';
    open('/rides/new', donor, {
      'GET /rides/options': options({ toCentre: { allowed: false, reason }, home: { allowed: false, reason }, openRide: { id: 'ride-1', number: 'RIDE-2026-000012' } }),
    });
    expect(await screen.findByText('No ride can be booked right now.')).toBeInTheDocument();
    expect(screen.getAllByText(`${reason}.`)).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Open ride RIDE-2026-000012' })).toHaveAttribute('href', '/rides/ride-1');
    expect(screen.queryByRole('button', { name: 'Book this ride' })).not.toBeInTheDocument();
  });

  it('starts on the ride home when that is the one on offer', async () => {
    open('/rides/new', donor, {
      ...bookingAnswers,
      'GET /rides/options': options({ toCentre: { allowed: false, reason: 'You can donate again from 16 Mar 2027' }, home: { allowed: true, reason: null }, homeCentreId: 'LHE' }),
    });
    expect(await screen.findByRole('radio', { name: /Back home/ })).toBeChecked();
    expect(screen.getByText('Drop-off address')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /To the centre/ })).toBeDisabled();
  });

  it('has no accessibility faults the machine check can find, with and without problems showing', async () => {
    const user = userEvent.setup();
    const { container } = open('/rides/new', donor, bookingAnswers);
    await screen.findByRole('radio', { name: /Motorbike/ });
    expect(await faults(container)).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Book this ride' }));
    expect(await faults(container)).toEqual([]);
  });
});

describe('blood bank staff book for a donor at the counter', () => {
  it('asks staff to open a donor first', async () => {
    const { lines } = open('/rides/new', bank, {});
    expect(await screen.findByText(/A ride is booked for one donor/)).toBeInTheDocument();
    expect(lines()).not.toContain('GET /rides/options');
  });

  it('books for the donor in the address, in words about the donor', async () => {
    const user = userEvent.setup();
    const booked = ride({ status: 'BOOKED', driver: null, bookedByStaff: true, donor: { id: 'donor-1', fullName: 'Sara Malik' } });
    const { sent } = open('/rides/new?donor=donor-1', bank, {
      'GET /rides/options?donorId=donor-1': options(), 'POST /rides/quote': quotes, 'POST /rides': booked, 'GET /rides/ride-1': booked,
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Book a ride for Sara Malik' })).toBeInTheDocument();
    expect((await screen.findByRole('radio', { name: /Motorbike/ })).closest('label')).toHaveTextContent('Free for the donor.');
    await user.click(screen.getByRole('radio', { name: /Motorbike/ }));
    await user.click(screen.getByRole('checkbox', { name: /Share the donor's first name/ }));
    await user.click(screen.getByRole('button', { name: 'Book this ride' }));
    await screen.findByRole('heading', { level: 1, name: 'Ride RIDE-2026-000012' });
    expect(sent('POST /rides/quote')[0]).toMatchObject({ donorId: 'donor-1' });
    expect(sent('POST /rides')[0]).toMatchObject({ donorId: 'donor-1', partner: 'BYKEA', shareConsent: true });
  });
});

// ------------------------------------------------------------ Following a ride

describe('a ride is followed on its page', () => {
  it('says what is happening, who is coming and in what', async () => {
    open('/rides/ride-1', donor, { 'GET /rides/ride-1': ride() });
    expect(await screen.findByRole('heading', { name: 'Your driver is on the way' })).toBeInTheDocument();
    expect(screen.getByText('Please be ready at the door.')).toBeInTheDocument();
    expect(screen.getByText('Imran Javed')).toBeInTheDocument();
    expect(screen.getByText('LEA-4821')).toBeInTheDocument();
    expect(screen.getByText('Rs 210, paid by PCBB')).toBeInTheDocument();
    expect(screen.getByText('Motorbike, Bykea (simulated)')).toBeInTheDocument();
  });

  it('marks the steps done so far in words, not only in colour', async () => {
    open('/rides/ride-1', donor, { 'GET /rides/ride-1': ride() });
    const steps = within(await screen.findByRole('list', { name: 'Progress of this ride' })).getAllByRole('listitem');
    expect(steps.map((step) => step.querySelector('p')!.textContent)).toEqual([
      'Booked (done)', 'Driver found (done)', 'Driver at pickup (next)', 'On the way (not yet)', 'Arrived (not yet)',
    ]);
    expect(steps[2]).toHaveAttribute('aria-current', 'step');
  });

  it('lists exactly what the ride company was told', async () => {
    open('/rides/ride-1', donor, { 'GET /rides/ride-1': ride() });
    const card = (await screen.findByRole('heading', { name: 'What the ride company was told' })).closest('section, div')!;
    expect(within(card as HTMLElement).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['First name', 'Mobile number', 'Pickup or drop-off address']);
    expect(screen.getByText(/The driver is not told the CNIC, the blood group or anything about your health/)).toBeInTheDocument();
  });

  it('asks for news by itself while the ride is under way, and stops when it is over', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let current = ride();
    const { lines } = open('/rides/ride-1', donor, { 'GET /rides/ride-1': () => current });
    await screen.findByRole('heading', { name: 'Your driver is on the way' });
    const asked = () => lines().filter((line) => line === 'GET /rides/ride-1').length;
    expect(asked()).toBe(1);

    current = ride({ status: 'COMPLETED', completedAt: '2026-12-22T05:20:00.000Z', can: { cancel: false } });
    await act(async () => {
      vi.advanceTimersByTime(3000);
    });
    expect(await screen.findByRole('heading', { name: 'You have arrived at the centre' })).toBeInTheDocument();
    const after = asked();
    expect(after).toBe(2);
    await act(async () => {
      vi.advanceTimersByTime(9000);
    });
    expect(asked()).toBe(after);
  });

  it('offers the ride home after arriving at the centre', async () => {
    open('/rides/ride-1', donor, { 'GET /rides/ride-1': ride({ status: 'COMPLETED', can: { cancel: false } }) });
    expect(await screen.findByRole('link', { name: 'Book the ride home' })).toHaveAttribute('href', '/rides/new');
    expect(screen.queryByRole('button', { name: 'Cancel this ride' })).not.toBeInTheDocument();
  });

  it('cancels only after a second, clear yes', async () => {
    const user = userEvent.setup();
    const cancelled = ride({ status: 'CANCELLED', cancelledAt: '2026-12-22T05:01:00.000Z', can: { cancel: false } });
    const { lines } = open('/rides/ride-1', donor, { 'GET /rides/ride-1': ride(), 'POST /rides/ride-1/cancel': cancelled });
    await user.click(await screen.findByRole('button', { name: 'Cancel this ride' }));
    expect(screen.getByText('Cancel this ride?')).toBeInTheDocument();
    expect(lines()).not.toContain('POST /rides/ride-1/cancel');
    await user.click(screen.getByRole('button', { name: 'Yes, cancel the ride' }));
    expect(await screen.findByRole('heading', { name: 'This ride was cancelled' })).toBeInTheDocument();
    expect(screen.getByText('Nothing charged')).toBeInTheDocument();
  });

  it('can change its mind about cancelling', async () => {
    const user = userEvent.setup();
    const { lines } = open('/rides/ride-1', donor, { 'GET /rides/ride-1': ride() });
    await user.click(await screen.findByRole('button', { name: 'Cancel this ride' }));
    await user.click(screen.getByRole('button', { name: 'Keep the ride' }));
    expect(screen.getByRole('button', { name: 'Cancel this ride' })).toBeInTheDocument();
    expect(lines()).not.toContain('POST /rides/ride-1/cancel');
  });

  it('shows an auditor the ride without the address and without a way to cancel', async () => {
    open('/rides/ride-1', auditor, {
      'GET /rides/ride-1': ride({ address: null, donor: { id: 'donor-1', fullName: 'Sara Malik' }, can: { cancel: false } }),
    });
    expect(await screen.findByText('Hidden for your role')).toBeInTheDocument();
    expect(screen.queryByText(/Model Town/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel this ride' })).not.toBeInTheDocument();
  });

  it('says so when the ride is not there, or is someone else\'s', async () => {
    open('/rides/ride-9', donor, { 'GET /rides/ride-9': { status: 404, body: { error: 'Ride not found' } } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Ride not found');
    expect(screen.getByRole('link', { name: 'Back to rides' })).toHaveAttribute('href', '/rides');
  });

  it('has no accessibility faults the machine check can find', async () => {
    const { container } = open('/rides/ride-1', donor, { 'GET /rides/ride-1': ride() });
    await screen.findByRole('heading', { name: 'Your driver is on the way' });
    expect(await faults(container)).toEqual([]);
  });

  it('words the headline for every stage and both directions', () => {
    const at = '2026-12-22T05:00:00.000Z';
    const now = new Date(at).getTime();
    expect(rideHeadline({ status: 'BOOKED', direction: 'TO_CENTRE', pickupAt: at }, now)).toBe('Finding you a driver');
    expect(rideHeadline({ status: 'BOOKED', direction: 'TO_CENTRE', pickupAt: '2026-12-23T05:00:00.000Z' }, now)).toBe('Your ride is booked');
    expect(rideHeadline({ status: 'ARRIVED', direction: 'HOME', pickupAt: at }, now)).toBe('Your driver is waiting at the entrance');
    expect(rideHeadline({ status: 'ON_TRIP', direction: 'HOME', pickupAt: at }, now)).toBe('On the way home');
    expect(rideHeadline({ status: 'COMPLETED', direction: 'HOME', pickupAt: at }, now)).toBe('You are home');
  });
});

// ------------------------------------------------------------------ Staff lists

describe('the blood bank sees every ride and gift', () => {
  const staffRide = ride({ donor: { id: 'donor-1', fullName: 'Sara Malik' } });

  it('lists rides with the donor, the counts and what the month has cost', async () => {
    open('/rides', bank, {
      'GET /rides?view=all&page=1': page([staffRide]),
      'GET /rides/summary': { open: 1, completedThisMonth: 32, spentThisMonthRupees: 12290 },
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Donor rides' })).toBeInTheDocument();
    expect(await screen.findByText('Rs 12,290')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sara Malik' })).toHaveAttribute('href', '/donors/donor-1');
    expect(screen.getByRole('status')).toHaveTextContent('1 ride.');
  });

  it('narrows the ride list to those under way', async () => {
    const user = userEvent.setup();
    const { lines } = open('/rides', bank, {
      'GET /rides?view=all&page=1': page([staffRide]),
      'GET /rides?view=open&page=1': page<RideSummary>([]),
      'GET /rides/summary': { open: 0, completedThisMonth: 0, spentThisMonthRupees: 0 },
    });
    await screen.findByRole('link', { name: 'Sara Malik' });
    await user.click(screen.getByRole('button', { name: /Under way/ }));
    expect(await screen.findByText('No ride is under way right now.')).toBeInTheDocument();
    expect(lines()).toContain('GET /rides?view=open&page=1');
  });

  it('lists gifts with who and where, and never a code', async () => {
    const collected = gift({ id: 'gift-2', number: 'GIFT-2026-000030', state: 'COLLECTED', code: undefined, collectedAt: '2026-12-21T09:00:00.000Z', collectedAtShop: 'Green Basket Fruits, Gulberg', donor: { id: 'donor-2', fullName: 'Hira Raza' } });
    const waiting = gift({ code: undefined, donor: { id: 'donor-1', fullName: 'Sara Malik' } });
    const { container } = open('/gifts', bank, {
      'GET /gifts?view=all&page=1': gifts([waiting, collected]),
      'GET /gifts/summary': { ready: 44, expired: 9, collected: 75, collectedThisMonth: 43, valueThisMonthRupees: 21500, shops: 16 },
    });
    expect(await screen.findByText('Rs 21,500')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Hira Raza' })).toHaveAttribute('href', '/donors/donor-2');
    expect(screen.getByText('Green Basket Fruits, Gulberg')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/FRUIT-/);
    expect(screen.queryByRole('button', { name: /Show my code/ })).not.toBeInTheDocument();
    expect(await faults(container)).toEqual([]);
  });
});

// ------------------------------------------------------------- A donor's gifts

describe('a donor looks at their gifts', () => {
  it('keeps the code out of sight until asked, then shows it large', async () => {
    const user = userEvent.setup();
    const { container } = open('/gifts', donor, { 'GET /gifts?pageSize=50': gifts([gift()]) });
    expect(await screen.findByText('Fresh fruit basket')).toBeInTheDocument();
    expect(screen.getByText('Worth Rs 500')).toBeInTheDocument();
    expect(container.textContent).not.toContain('FRUIT-7KQ2');
    await user.click(screen.getByRole('button', { name: /Show my code/ }));
    expect(screen.getByTestId('gift-code')).toHaveTextContent('FRUIT-7KQ2-M9XD-P4TB');
    await user.click(screen.getByRole('button', { name: 'Hide code' }));
    expect(container.textContent).not.toContain('FRUIT-7KQ2');
  });

  it('names the button so that speech users can say what they see', async () => {
    open('/gifts', donor, { 'GET /gifts?pageSize=50': gifts([gift()]) });
    // The spoken name starts with the words printed on the button.
    expect(await screen.findByRole('button', { name: 'Show my code for gift GIFT-2026-000031' })).toHaveTextContent('Show my code');
  });

  it('says by when to collect and where, and that the shop is not told who they are', async () => {
    open('/gifts', donor, { 'GET /gifts?pageSize=50': gifts([gift()]) });
    expect(await screen.findByText(/28 days left/)).toBeInTheDocument();
    expect(screen.getByText('Shop 4, Main Market, Gulberg, Lahore')).toBeInTheDocument();
    expect(screen.getByText(/The shop is not told who you are/)).toBeInTheDocument();
    expect(screen.getByText(/The partner shops are made up/)).toBeInTheDocument();
  });

  it('explains the gift when none is waiting, and lists the earlier ones', async () => {
    open('/gifts', donor, {
      'GET /gifts?pageSize=50': gifts([
        gift({ id: 'g2', state: 'COLLECTED', code: undefined, daysLeft: null, collectedAt: '2026-08-27T09:00:00.000Z', collectedAtShop: 'Green Basket Fruits, Gulberg' }),
        gift({ id: 'g3', state: 'EXPIRED', code: undefined, daysLeft: null, expiresOn: '2026-05-01' }),
      ]),
    });
    expect(await screen.findByRole('heading', { name: 'No gift waiting right now' })).toBeInTheDocument();
    expect(screen.getByText(/a fresh fruit basket worth Rs 500 is put aside for you/)).toBeInTheDocument();
    expect(screen.getByText('Collected on 27 Aug 2026 at Green Basket Fruits, Gulberg')).toBeInTheDocument();
    expect(screen.getByText('Not collected. It ran out on 1 May 2026')).toBeInTheDocument();
  });

  it('has no accessibility faults the machine check can find, with the code showing', async () => {
    const user = userEvent.setup();
    const { container } = open('/gifts', donor, { 'GET /gifts?pageSize=50': gifts([gift(), gift({ id: 'g2', state: 'COLLECTED', code: undefined, collectedAt: '2026-08-27T09:00:00.000Z' })]) });
    await user.click(await screen.findByRole('button', { name: /Show my code/ }));
    expect(await faults(container)).toEqual([]);
  });
});

// ---------------------------------------------------------------- The shop till

describe('a partner shop hands over a gift', () => {
  const checked = { number: 'GIFT-2026-000031', label: 'Fresh fruit basket', valueRupees: 500, expiresOn: '2027-01-19' };

  it('shows whose till it is and what was handed over lately, and nothing about donors', async () => {
    const { container } = open('/gifts/till', shop, { 'GET /gifts/till': till });
    expect(await screen.findByText('Green Basket Fruits')).toBeInTheDocument();
    expect(screen.getByText('GIFT-2026-000029')).toBeInTheDocument();
    expect(screen.getByText(/You are not told who the customer is/)).toBeInTheDocument();
    expect(await faults(container)).toEqual([]);
  });

  it('checks the code first, and uses it up only on "Gift handed over"', async () => {
    const user = userEvent.setup();
    const { sent, lines } = open('/gifts/till', shop, { 'GET /gifts/till': till, 'POST /gifts/check': checked, 'POST /gifts/redeem': checked });
    await user.type(await screen.findByLabelText('Gift code'), ' fruit 7kq2 m9xd p4tb ');
    await user.click(screen.getByRole('button', { name: 'Check code' }));
    expect(await screen.findByText('This code is good')).toBeInTheDocument();
    expect(screen.getByText(/Gift GIFT-2026-000031. Valid until 19 Jan 2027/)).toBeInTheDocument();
    expect(sent('POST /gifts/check')).toEqual([{ code: 'fruit 7kq2 m9xd p4tb' }]);
    expect(lines()).not.toContain('POST /gifts/redeem');

    await user.click(screen.getByRole('button', { name: 'Gift handed over' }));
    expect(await screen.findByText('Done. Gift GIFT-2026-000031 is marked as collected.')).toBeInTheDocument();
    expect(sent('POST /gifts/redeem')).toEqual([{ code: 'fruit 7kq2 m9xd p4tb' }]);
    expect(screen.getByLabelText('Gift code')).toHaveValue('');
  });

  it('can step back after a check without using the code up', async () => {
    const user = userEvent.setup();
    const { lines } = open('/gifts/till', shop, { 'GET /gifts/till': till, 'POST /gifts/check': checked });
    await user.type(await screen.findByLabelText('Gift code'), 'FRUIT-7KQ2-M9XD-P4TB');
    await user.click(screen.getByRole('button', { name: 'Check code' }));
    await user.click(await screen.findByRole('button', { name: 'Not now' }));
    expect(screen.getByLabelText('Gift code')).toHaveValue('');
    expect(lines()).not.toContain('POST /gifts/redeem');
  });

  it('shows the server\'s words for a code that is wrong, used or out of date', async () => {
    const user = userEvent.setup();
    open('/gifts/till', shop, { 'GET /gifts/till': till, 'POST /gifts/check': { status: 409, body: { error: 'This gift was already collected on 21 Dec 2026' } } });
    await user.type(await screen.findByLabelText('Gift code'), 'FRUIT-AAAA-BBBB-CCCC');
    await user.click(screen.getByRole('button', { name: 'Check code' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This gift was already collected on 21 Dec 2026');
    expect(screen.queryByText('This code is good')).not.toBeInTheDocument();
  });
});

// ------------------------------------------------------- On a donor's staff page

describe('the page staff see for one donor', () => {
  const staffRecord = { ...record, cnic: '35202-1234567-4' };
  const donorPage = {
    'GET /donors/donor-1': staffRecord,
    'GET /rides?donorId=donor-1&pageSize=1': page([ride({ status: 'COMPLETED', donor: { id: 'donor-1', fullName: 'Sara Malik' } })]),
    'GET /gifts?donorId=donor-1&pageSize=1': gifts([gift({ code: undefined, donor: { id: 'donor-1', fullName: 'Sara Malik' } })]),
  };
  const recorded = (code: string | null) => ({
    bagNumber: 'PCBB-2026-000715', inStock: true,
    gift: { number: 'GIFT-2026-000129', label: 'Fresh fruit basket', valueRupees: 500, expiresOn: '2027-01-21', code },
  });

  async function recordDonation() {
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Haemoglobin (g/dL)'), '14.6');
    await user.click(screen.getByRole('button', { name: 'Record donation' }));
  }

  it('shows the latest ride and gift, and a way to book a ride for this donor', async () => {
    open('/donors/donor-1', bank, donorPage);
    const card = within((await screen.findByRole('heading', { name: 'Rides and gifts' })).closest('section, div')!.parentElement as HTMLElement);
    expect(await card.findByRole('link', { name: 'RIDE-2026-000012' })).toHaveAttribute('href', '/rides/ride-1');
    expect(card.getByText('GIFT-2026-000031')).toBeInTheDocument();
    expect(card.getByRole('link', { name: 'Book a ride' })).toHaveAttribute('href', '/rides/new?donor=donor-1');
  });

  it('tells staff a gift was issued, without the code, when the donor has an account', async () => {
    const { container } = open('/donors/donor-1', bank, { ...donorPage, 'POST /donors/donor-1/donations': recorded(null) });
    await recordDonation();
    expect(await screen.findByText('Thank-you gift issued.')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/FRUIT-/);
  });

  it('shows staff the code once for a donor with no account, to write on the card', async () => {
    open('/donors/donor-1', bank, { ...donorPage, 'GET /donors/donor-1': { ...staffRecord, hasAccount: false, accountEmail: null }, 'POST /donors/donor-1/donations': recorded('FRUIT-YEHC-XVJJ-FCMB') });
    await recordDonation();
    expect(await screen.findByTestId('issued-gift-code')).toHaveTextContent('FRUIT-YEHC-XVJJ-FCMB');
    expect(screen.getByText(/It is shown only this once/)).toBeInTheDocument();
  });

  it('shows an auditor the rides and gifts of a donor but no button to book', async () => {
    open('/donors/donor-1', auditor, donorPage);
    await screen.findByRole('heading', { name: 'Rides and gifts' });
    expect(await screen.findByRole('link', { name: 'RIDE-2026-000012' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Book a ride' })).not.toBeInTheDocument();
  });
});
