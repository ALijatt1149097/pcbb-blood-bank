// Tests for the appointment, donor card, desk and reward screens, drawn the
// way each role meets them. A stand-in answers for the API, so these check
// what the screens show and send, not the rules themselves. The rules are
// tested where they live: app/api/src/appointments.test.ts, card.test.ts and
// rewards.test.ts.
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import jsQR from 'jsqr';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  Availability, BookingState, DayAvailability, DayList, DonorCardInfo, DonorDetail, MyVisits, Rewards, ScanResult, User, Visit,
} from '../api';
import { App } from '../App';
import { AuthProvider } from '../auth';
import { qrMatrix } from '../components/QrCode';
import { calendarFile, shiftDay, timeText, weekColumn } from '../lib/visits';

// ------------------------------------------------------------- Made-up data

const person = (role: User['role'], fullName: string): User => ({
  id: `user-${role}`, email: `${role.toLowerCase()}@example.com`, fullName, role, hospital: null, nadraVerified: role === 'DONOR',
});
const sara = person('DONOR', 'Sara Malik');
const bank = person('BANK_STAFF', 'Bilal Bank');
const lab = person('LAB_TECH', 'Lubna Lab');
const auditor = person('AUDITOR', 'Asad Auditor');

const lahore = { id: 'LHE', name: 'PCBB Lahore Centre', city: 'Lahore', address: '22 Canal Road, Gulberg, Lahore' };
const karachi = { id: 'KHI', name: 'PCBB Karachi Centre', city: 'Karachi', address: 'Plot 14, Block 6, Saddar, Karachi' };
const centres = { centres: [karachi, lahore] };

const nothingAllowed = { cancel: false, move: false, arrive: false, undoArrive: false, defer: false };
/** A visit as a donor is sent it: on Thursday 24 December 2026 at half past ten, without the donor block. */
const visit = (over: Partial<Visit> = {}): Visit => ({
  id: 'visit-1', number: 'APT-2026-000012', centre: lahore, day: '2026-12-24', slot: '10:30', slotEnds: '11:00',
  startsAt: '2026-12-24T05:30:00.000Z', status: 'BOOKED', bookedByStaff: false, arrivedAt: null, checkedInWith: null,
  closedNote: null, createdAt: '2026-12-22T04:00:00.000Z', donor: null, can: { ...nothingAllowed, cancel: true, move: true }, ...over,
});
const who = { id: 'donor-1', fullName: 'Sara Malik', bloodGroup: 'B+', city: 'Lahore', cnic: '35202-*******-1' };
/** The same visit as the desk is sent it, on the day itself. */
const deskVisit = (over: Partial<Visit> = {}): Visit =>
  visit({ day: '2026-12-22', startsAt: '2026-12-22T05:30:00.000Z', donor: who, can: { ...nothingAllowed, cancel: true, move: true, arrive: true }, ...over });

const mayBook: BookingState = { allowed: true, reason: null, earliestDay: '2026-12-22', suggestedCentre: 'LHE' };
const mine = (over: Partial<MyVisits> = {}): MyVisits => ({ upcoming: null, booking: mayBook, past: [], ...over });

/**
 * Four weeks of free places from Tuesday 22 December 2026, made the way the
 * server makes them: closed on Sundays, a Friday prayer break, four places
 * per half hour. Some days are bent so every kind of day is in the list.
 */
function availability(): Availability {
  const days: DayAvailability[] = [];
  for (let n = 0; n <= 28; n += 1) {
    const day = shiftDay('2026-12-22', n);
    const column = weekColumn(day);
    const times: string[] = [];
    for (let minutes = 9 * 60; minutes < 17 * 60; minutes += 30) {
      const time = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${minutes % 60 === 0 ? '00' : '30'}`;
      if (column === 4 && time >= '12:30' && time < '14:00') continue;
      times.push(time);
    }
    const slots = (column === 6 ? [] : times).map((time) => {
      const end = Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) + 30;
      return { time, ends: `${String(Math.floor(end / 60)).padStart(2, '0')}:${end % 60 === 0 ? '00' : '30'}`, left: 4, tooLate: false };
    });
    // Today is over, tomorrow is full, and on Thursday one time is nearly gone and one is gone.
    if (n === 0) slots.forEach((slot) => (slot.tooLate = true));
    if (n === 1) slots.forEach((slot) => (slot.left = 0));
    if (n === 2) slots.forEach((slot) => (slot.left = slot.time === '10:30' ? 3 : slot.time === '11:00' ? 0 : 4));
    days.push({ day, open: column !== 6, free: slots.filter((slot) => !slot.tooLate).reduce((sum, slot) => sum + slot.left, 0), slots });
  }
  return {
    centre: lahore, today: '2026-12-22', lastDay: '2027-01-19', days,
    rules: {
      opens: '09:00', closes: '17:00', slotMinutes: 30, fridayBreak: { from: '12:30', to: '14:00' }, placesPerSlot: 4,
      bookAheadDays: 28, noticeMinutes: 60, maxMissed: 3, missedWindowDays: 90,
    },
  };
}

const CODE = 'PCBB1.0123456789ABCDEF01234567.89ABCDEF0123456789ABCDEF';
const card = (over: Partial<DonorCardInfo> = {}): DonorCardInfo => ({
  code: CODE, reference: '0123-4567', issuedAt: '2026-12-01T06:00:00.000Z', lastScannedAt: null,
  holder: { fullName: 'Sara Malik', bloodGroup: 'B+', city: 'Lahore', donorSince: 2024, donations: 4, level: 'Silver donor' }, ...over,
});

const record: DonorDetail = {
  id: 'donor-1', fullName: 'Sara Malik', gender: 'F', bloodGroup: 'B+', cnic: '35202-*******-1', city: 'Lahore', nadraVerified: true,
  lastDonationAt: '2026-08-01', hasAccount: true, createdAt: '2024-03-01T00:00:00.000Z', phone: '0300-*****67', fatherName: null,
  dateOfBirth: null, address: null, nextEligibleOn: '2026-10-24', eligibility: { eligible: true, reason: '' },
};
const scan = (over: Partial<ScanResult> = {}): ScanResult => ({ donor: record, donations: 4, level: 'Silver donor', visit: deskVisit(), ...over });

const levels = [
  { id: 'NEW', name: 'New donor', points: 0 }, { id: 'BRONZE', name: 'Bronze donor', points: 100 }, { id: 'SILVER', name: 'Silver donor', points: 300 },
  { id: 'GOLD', name: 'Gold donor', points: 600 }, { id: 'PLATINUM', name: 'Platinum donor', points: 1200 }, { id: 'DIAMOND', name: 'Diamond donor', points: 2500 },
];
const rewards = (over: Partial<Rewards> = {}): Rewards => ({
  holder: { fullName: 'Sara Malik', bloodGroup: 'B+' }, points: 420, donations: 4,
  level: { id: 'SILVER', name: 'Silver donor', points: 300, reachedOn: '2026-03-10' },
  next: { id: 'GOLD', name: 'Gold donor', points: 600, pointsToGo: 180 },
  badges: [
    { id: 'FIRST_DONATION', name: 'First donation', how: 'Give blood for the first time.', earned: true, earnedOn: '2024-03-01', have: 1, need: 1 },
    { id: 'THREE_DONATIONS', name: 'Three donations', how: 'Give blood three times.', earned: true, earnedOn: '2026-03-10', have: 3, need: 3 },
    { id: 'FIVE_DONATIONS', name: 'Five donations', how: 'Give blood five times.', earned: false, earnedOn: null, have: 4, need: 5 },
    { id: 'CARD_CHECK_IN', name: 'Card carrier', how: 'Check in at the desk with your donor card.', earned: false, earnedOn: null, have: 0, need: 1 },
  ],
  history: [
    { on: '2026-08-01', points: 100, why: 'Donation' },
    { on: '2026-08-01', points: 20, why: 'Came to a booked visit' },
    { on: '2026-03-10', points: 100, why: 'Donation' },
  ],
  levels, pointRules: { donation: 100, keptVisit: 20, invitedFriend: 50, joinedByInvite: 50 }, ...over,
});

// ------------------------------------------------------- A stand-in for the API

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
type Answer = unknown | ((body: Record<string, unknown>) => unknown);

/**
 * Answers the app's calls from a table of "METHOD /path" lines. An answer of
 * the form { status, body } is sent as that error. Every call is kept, so a
 * test can look at what a screen sent.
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

const menuNames = () => within(screen.getByRole('navigation', { name: 'Main' })).getAllByRole('link').map((link) => link.textContent);
const title = (name: string) => screen.findByRole('heading', { level: 1, name });

/** The machine check for accessibility faults. Colour contrast is measured in a real browser instead. */
async function faults(container: HTMLElement) {
  const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  return results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

// ------------------------------------------------------------------ The menu

describe('who gets which screens', () => {
  const dayList: DayList = { centre: lahore, day: '2026-12-22', today: '2026-12-22', open: true, counts: { booked: 0, arrived: 0, donated: 0, deferred: 0, cancelled: 0, missed: 0 }, items: [] };

  it('gives a donor Appointments, My card and Rewards, but not the desk', async () => {
    open('/appointments', sara, { 'GET /appointments/mine': mine() });
    await title('My appointments');
    expect(menuNames()).toEqual(expect.arrayContaining(['Appointments', 'My card', 'Rewards']));
    expect(menuNames()).not.toContain('Desk');
  });

  it('gives the blood bank Appointments and the desk, but no card or rewards of its own', async () => {
    open('/appointments', bank, { 'GET /appointments/centres': centres, 'GET /appointments?centre=LHE': dayList });
    await title('Appointments');
    expect(menuNames()).toEqual(expect.arrayContaining(['Appointments', 'Desk']));
    expect(menuNames()).not.toContain('My card');
    expect(menuNames()).not.toContain('Rewards');
  });

  it('lets an auditor read the day list without anything to press', async () => {
    open('/appointments', auditor, { 'GET /appointments/centres': centres, 'GET /appointments?centre=LHE': { ...dayList, items: [deskVisit({ can: nothingAllowed })], counts: { ...dayList.counts, booked: 1 } } });
    expect(await screen.findByRole('link', { name: 'Sara Malik' })).toBeVisible();
    expect(menuNames()).not.toContain('Desk');
    expect(screen.queryByRole('button', { name: /Check in/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Scan a donor card' })).not.toBeInTheDocument();
    expect(screen.getByText(/You can read this list/)).toBeVisible();
  });

  it('sends a donor away from the desk address without asking the server about any card', async () => {
    const { lines } = open('/desk', sara, { 'GET /account': { donor: null } });
    await waitFor(() => expect(menuNames()).toContain('My card'));
    expect(screen.queryByRole('heading', { name: 'Donation desk' })).not.toBeInTheDocument();
    expect(lines()).not.toContain('POST /card/scan');
  });

  it('sorts a donor\'s menu into a few named groups, so nobody reads fourteen links in a row', async () => {
    open('/appointments', sara, { 'GET /appointments/mine': mine() });
    await title('My appointments');
    const menu = within(screen.getByRole('navigation', { name: 'Main' }));
    const groups = menu.getAllByRole('group');
    expect(groups.map((group) => group.getAttribute('aria-labelledby')).map((id) => document.getElementById(id!)!.textContent)).toEqual(['Give blood', 'Help someone', 'Yours']);
    expect(within(menu.getByRole('group', { name: 'Give blood' })).getAllByRole('link').map((link) => link.textContent)).toEqual(['Appointments', 'Drives', 'Rides', 'Map']);
    expect(within(menu.getByRole('group', { name: 'Yours' })).getAllByRole('link').map((link) => link.textContent)).toEqual(['My card', 'Rewards', 'Gifts', 'Community']);
    // No group holds more than six links.
    for (const group of groups) expect(within(group).getAllByRole('link').length).toBeLessThanOrEqual(6);
  });

  it('gives staff their own groups, with the blood itself first', async () => {
    open('/appointments', bank, { 'GET /appointments/centres': centres, 'GET /appointments?centre=LHE': dayList });
    await title('Appointments');
    const menu = within(screen.getByRole('navigation', { name: 'Main' }));
    expect(within(menu.getByRole('group', { name: 'Blood' })).getAllByRole('link').map((link) => link.textContent)).toEqual(['Donors', 'Stock', 'Requests', 'Payments', 'Forecast']);
    expect(menu.getByRole('group', { name: 'Donor visits' })).toBeInTheDocument();
    expect(menu.getByRole('group', { name: 'Urgent needs' })).toBeInTheDocument();
    expect(menu.queryByRole('group', { name: 'Yours' })).not.toBeInTheDocument();
  });

  it('folds the menu behind a Menu button on a phone, and Escape or choosing a link folds it again', async () => {
    open('/appointments', sara, { 'GET /appointments/mine': mine() });
    await title('My appointments');
    const button = screen.getByRole('button', { name: /Menu/ });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveAttribute('aria-controls', screen.getByRole('navigation', { name: 'Main' }).id);
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    await userEvent.keyboard('{Escape}');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(button);
    await userEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'My card' }));
    await waitFor(() => expect(button).toHaveAttribute('aria-expanded', 'false'));
  });

  it('gives the lab none of it', async () => {
    const { lines } = open('/card', lab, {});
    await screen.findByRole('navigation', { name: 'Main' });
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'My donor card' })).not.toBeInTheDocument());
    for (const name of ['Appointments', 'Desk', 'My card', 'Rewards']) expect(menuNames()).not.toContain(name);
    expect(lines()).not.toContain('GET /card');
  });
});

// ------------------------------------------------------ The donor's dashboard

describe("the shortcuts on a donor's dashboard", () => {
  const account = { user: sara, donor: record, donations: [] };

  it('show the next visit and the level, and lead to the three screens', async () => {
    open('/dashboard', sara, { 'GET /account': account, 'GET /appointments/mine': mine({ upcoming: visit() }), 'GET /rewards': rewards() });
    const shortcuts = within(await screen.findByRole('navigation', { name: 'Your visits, card and rewards' }));
    expect(await shortcuts.findByRole('link', { name: /Your next visit.*Thu 24 Dec, 10:30 am/ })).toHaveAttribute('href', '/appointments');
    expect(shortcuts.getByRole('link', { name: /Show my donor card/ })).toHaveAttribute('href', '/card');
    expect(await shortcuts.findByRole('link', { name: /420 points.*Silver donor/ })).toHaveAttribute('href', '/rewards');
  });

  it('offer to book when nothing is booked', async () => {
    open('/dashboard', sara, { 'GET /account': account, 'GET /appointments/mine': mine(), 'GET /rewards': rewards() });
    const shortcuts = within(await screen.findByRole('navigation', { name: 'Your visits, card and rewards' }));
    expect(await shortcuts.findByRole('link', { name: /Book a visit/ })).toHaveAttribute('href', '/appointments/new');
  });

  it('do not take the record down with them when they cannot be loaded', async () => {
    open('/dashboard', sara, { 'GET /account': account });
    expect(await screen.findByText('Your donor record')).toBeVisible();
    expect(screen.getByRole('link', { name: /My rewards/ })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

// -------------------------------------------------------- A donor's own visits

describe('My appointments', () => {
  it('shows the next visit in words a person would use', async () => {
    const { container } = open('/appointments', sara, { 'GET /appointments/mine': mine({ upcoming: visit() }) });
    expect(await screen.findByText('Thursday 24 December 2026')).toBeVisible();
    expect(screen.getByText('10:30 am to 11:00 am')).toBeVisible();
    expect(screen.getByText('PCBB Lahore Centre')).toBeVisible();
    expect(screen.getByText('22 Canal Road, Gulberg, Lahore')).toBeVisible();
    expect(screen.getByText('APT-2026-000012')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Show my donor card' })).toHaveAttribute('href', '/card');
    expect(screen.getByRole('link', { name: 'Change day or time' })).toHaveAttribute('href', '/appointments/new?move=visit-1');
    // One open visit at a time, so there is nothing to book while this one stands.
    expect(await faults(container)).toEqual([]);
  });

  it('asks before cancelling, and keeps the visit when the answer is no', async () => {
    const user = userEvent.setup();
    const { lines } = open('/appointments', sara, { 'GET /appointments/mine': mine({ upcoming: visit() }) });
    await user.click(await screen.findByRole('button', { name: 'Cancel visit' }));
    const question = within(screen.getByRole('group', { name: 'Cancel this visit?' }));
    await user.click(question.getByRole('button', { name: 'Keep my visit' }));
    expect(screen.getByRole('button', { name: 'Cancel visit' })).toBeVisible();
    expect(lines()).not.toContain('POST /appointments/visit-1/cancel');
  });

  it('cancels on yes, says so, and offers to book again', async () => {
    const user = userEvent.setup();
    let state = mine({ upcoming: visit() });
    const { lines } = open('/appointments', sara, {
      'GET /appointments/mine': () => state,
      'POST /appointments/visit-1/cancel': () => {
        state = mine({ past: [visit({ status: 'CANCELLED', can: nothingAllowed })] });
        return state.past[0];
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Cancel visit' }));
    await user.click(screen.getByRole('button', { name: 'Yes, cancel it' }));
    expect(await screen.findByText(/Your visit was cancelled/)).toBeVisible();
    expect(lines()).toContain('POST /appointments/visit-1/cancel');
    expect(screen.getByRole('heading', { name: 'You have no visit booked' })).toBeVisible();
    expect(screen.getAllByRole('link', { name: 'Book a visit' })[0]).toHaveAttribute('href', '/appointments/new');
    // The cancelled visit moved to the list of earlier ones, named in words.
    expect(within(screen.getByRole('table')).getByText('Cancelled')).toBeVisible();
  });

  it('says why no visit can be booked, with the date written out', async () => {
    const booking = { allowed: false, reason: 'You can give blood again from 2027-01-14', earliestDay: null, suggestedCentre: 'LHE' };
    open('/appointments', sara, { 'GET /appointments/mine': mine({ booking }) });
    expect(await screen.findByText('You can give blood again from 14 Jan 2027.')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Book a visit' })).not.toBeInTheDocument();
  });

  it('lists earlier visits with what happened to each', async () => {
    const past = [
      visit({ id: 'v3', day: '2026-08-01', status: 'DONATED', can: nothingAllowed }),
      visit({ id: 'v2', day: '2026-05-02', status: 'MISSED', can: nothingAllowed }),
      visit({ id: 'v1', day: '2026-03-10', status: 'DEFERRED', can: nothingAllowed }),
    ];
    open('/appointments', sara, { 'GET /appointments/mine': mine({ past }) });
    const rows = within(await screen.findByRole('table')).getAllByRole('row');
    expect(rows).toHaveLength(4);
    expect(rows[1]).toHaveTextContent('1 Aug 2026');
    expect(rows[1]).toHaveTextContent('Gave blood');
    expect(rows[2]).toHaveTextContent('Missed');
    expect(rows[3]).toHaveTextContent('Came, did not give');
  });
});

// ------------------------------------------------------------ Booking a visit

describe('booking a visit', () => {
  const answers = (extra: Record<string, Answer> = {}) => ({
    'GET /appointments/mine': mine(),
    'GET /appointments/centres': centres,
    'GET /appointments/availability?centre=LHE': availability(),
    ...extra,
  });

  it('starts at the centre in the donor\'s own city and shows free places before anything is chosen', async () => {
    const { container } = open('/appointments/new', sara, answers());
    expect(await screen.findByRole('radio', { name: 'Thursday 24 December, 59 free' })).toBeEnabled();
    expect(screen.getByRole('combobox', { name: 'Donation centre' })).toHaveValue('LHE');
    expect(screen.getByText('22 Canal Road, Gulberg, Lahore')).toBeVisible();
    expect(await faults(container)).toEqual([]);
  });

  it('does not let a closed, full or finished day be chosen, and says why', async () => {
    open('/appointments/new', sara, answers());
    expect(await screen.findByRole('radio', { name: 'Tuesday 22 December, Over' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Wednesday 23 December, Full' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Sunday 27 December, Closed' })).toBeDisabled();
  });

  it('marks the days before the next possible donation as too soon, and explains the 12 weeks', async () => {
    open('/appointments/new', sara, answers({ 'GET /appointments/mine': mine({ booking: { ...mayBook, earliestDay: '2026-12-28' } }) }));
    expect(await screen.findByRole('radio', { name: 'Thursday 24 December, Too soon' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Monday 28 December, 64 free' })).toBeEnabled();
    expect(screen.getByText(/next possible donation, which is on 28 Dec 2026/)).toBeVisible();
  });

  it('books in three choices, shows the choice before it is sent, and confirms it afterwards', async () => {
    const user = userEvent.setup();
    let state = mine();
    const { sent } = open('/appointments/new', sara, answers({
      'GET /appointments/mine': () => state,
      'POST /appointments': () => {
        state = mine({ upcoming: visit() });
        return state.upcoming;
      },
    }));
    await user.click(await screen.findByRole('radio', { name: 'Thursday 24 December, 59 free' }));
    // A full time cannot be chosen. A nearly full one says how many places are left.
    expect(screen.getByRole('radio', { name: '11:00 am, Full' })).toBeDisabled();
    await user.click(screen.getByRole('radio', { name: '10:30 am, 3 left' }));

    const summary = within(screen.getByRole('heading', { name: 'Your visit' }).closest('section, div')!.parentElement!);
    expect(summary.getByText('Thursday 24 December 2026')).toBeVisible();
    expect(summary.getByText('10:30 am to 11:00 am')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Book this visit' }));
    expect(await screen.findByText('Your visit is booked.')).toBeVisible();
    expect(sent('POST /appointments')).toEqual([{ centreId: 'LHE', day: '2026-12-24', slot: '10:30' }]);
    await title('My appointments');
  });

  it('says what is still to choose instead of sending half a booking', async () => {
    const user = userEvent.setup();
    const { lines } = open('/appointments/new', sara, answers());
    await screen.findByRole('radio', { name: 'Thursday 24 December, 59 free' });
    await user.click(screen.getByRole('button', { name: 'Book this visit' }));
    expect(screen.getByText('Choose a day')).toBeVisible();
    expect(screen.getByText('Choose a day, then a time')).toBeVisible();
    expect(lines()).not.toContain('POST /appointments');
  });

  it('shows the places as they are now when someone else took the last one', async () => {
    const user = userEvent.setup();
    const { lines } = open('/appointments/new', sara, answers({
      'POST /appointments': { status: 409, body: { error: 'That time has just been taken. Please choose another' } },
    }));
    await user.click(await screen.findByRole('radio', { name: 'Thursday 24 December, 59 free' }));
    await user.click(screen.getByRole('radio', { name: '10:30 am, 3 left' }));
    await user.click(screen.getByRole('button', { name: 'Book this visit' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That time has just been taken. Please choose another');
    // The time is unticked, and the free places were asked for again.
    expect(screen.getByRole('radio', { name: '10:30 am, 3 left' })).not.toBeChecked();
    await waitFor(() => expect(lines().filter((line) => line === 'GET /appointments/availability?centre=LHE')).toHaveLength(2));
  });

  it('explains instead of showing the form when booking is not possible', async () => {
    const booking = { allowed: false, reason: 'You already have a visit booked', earliestDay: null, suggestedCentre: 'LHE' };
    open('/appointments/new', sara, answers({ 'GET /appointments/mine': mine({ booking, upcoming: visit() }) }));
    expect(await screen.findByRole('heading', { name: 'A visit cannot be booked right now' })).toBeVisible();
    expect(screen.getByText('You already have a visit booked.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Book this visit' })).not.toBeInTheDocument();
  });

  it('changes a visit: shows what is booked now and sends the new choice to that visit', async () => {
    const user = userEvent.setup();
    let state = mine({ upcoming: visit(), booking: { ...mayBook, allowed: false, reason: 'You already have a visit booked' } });
    const { sent } = open('/appointments/new?move=visit-1', sara, answers({
      'GET /appointments/mine': () => state,
      'GET /appointments/visit-1': visit(),
      'POST /appointments/visit-1/move': (body: Record<string, unknown>) => {
        state = { ...state, upcoming: visit({ day: String(body.day), slot: String(body.slot), slotEnds: '15:00' }) };
        return state.upcoming;
      },
    }));
    await title('Change a visit');
    expect(await screen.findByText(/Now booked:/)).toHaveTextContent('Now booked: Thursday 24 December 2026 at 10:30 am, PCBB Lahore Centre');
    await user.click(await screen.findByRole('radio', { name: 'Monday 28 December, 64 free' }));
    await user.click(screen.getByRole('radio', { name: '2:30 pm, 4 left' }));
    await user.click(screen.getByRole('button', { name: 'Change the visit' }));
    expect(await screen.findByText('Your visit was changed.')).toBeVisible();
    expect(sent('POST /appointments/visit-1/move')).toEqual([{ centreId: 'LHE', day: '2026-12-28', slot: '14:30' }]);
  });
});

// ------------------------------------------------------------------ The desk

describe('the blood bank books and checks in', () => {
  const counts = { booked: 1, arrived: 0, donated: 0, deferred: 0, cancelled: 0, missed: 0 };
  const dayList = (items: Visit[], over: Partial<DayList> = {}): DayList => ({ centre: lahore, day: '2026-12-22', today: '2026-12-22', open: true, counts, items, ...over });

  it("shows the day's list with a masked CNIC and checks a donor in", async () => {
    const user = userEvent.setup();
    let items = [deskVisit()];
    const { container, sent } = open('/appointments', bank, {
      'GET /appointments/centres': centres,
      'GET /appointments?centre=LHE': () => dayList(items),
      'POST /appointments/visit-1/arrive': () => {
        items = [deskVisit({ status: 'ARRIVED', arrivedAt: '2026-12-22T05:27:00.000Z', checkedInWith: 'MANUAL', can: { ...nothingAllowed, undoArrive: true, defer: true } })];
        return items[0];
      },
    });
    expect(await screen.findByRole('heading', { name: /Tuesday 22 December 2026/ })).toHaveTextContent('(today)');
    expect(screen.getByText('35202-*******-1')).toBeVisible();
    expect(await faults(container)).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Check in: Sara Malik' }));
    expect(await screen.findByText('Sara Malik is checked in.')).toBeVisible();
    expect(sent('POST /appointments/visit-1/arrive')).toEqual([{}]);
    // What comes next is offered on the same row.
    expect(await screen.findByRole('link', { name: 'Record donation' })).toHaveAttribute('href', '/donors/donor-1');
    expect(screen.getByRole('button', { name: 'Did not give: Sara Malik' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Undo check-in: Sara Malik' })).toBeVisible();
  });

  it('moves from day to day and remembers the centre', async () => {
    const user = userEvent.setup();
    const { lines } = open('/appointments', bank, {
      'GET /appointments/centres': centres,
      'GET /appointments?centre=LHE': dayList([]),
      'GET /appointments?centre=LHE&day=2026-12-23': dayList([], { day: '2026-12-23' }),
      'GET /appointments?centre=KHI&day=2026-12-23': dayList([], { day: '2026-12-23', centre: karachi }),
    });
    expect(await screen.findByText(/Nobody is booked at PCBB Lahore Centre on Tue 22 Dec/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Today' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /Day after/ }));
    expect(await screen.findByRole('heading', { name: 'Wednesday 23 December 2026' })).toBeVisible();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Donation centre' }), 'KHI');
    expect(await screen.findByText(/Nobody is booked at PCBB Karachi Centre/)).toBeVisible();
    expect(lines()).toContain('GET /appointments?centre=KHI&day=2026-12-23');
    expect(sessionStorage.getItem('pcbb.desk-centre')).toBe('KHI');
  });

  it('books for a donor after finding them, and sends who the visit is for', async () => {
    const user = userEvent.setup();
    const found = { items: [{ ...record, phone: undefined }], total: 1, page: 1, pageSize: 8 };
    const { sent } = open('/appointments/new', bank, {
      'GET /appointments/centres': centres,
      'GET /donors?pageSize=8&search=Sara': found,
      'GET /appointments/for/donor-1': { donor: who, upcoming: null, booking: mayBook },
      'GET /appointments/availability?centre=LHE': availability(),
      'POST /appointments': deskVisit({ day: '2026-12-24' }),
      'GET /appointments?centre=LHE&day=2026-12-24': dayList([deskVisit({ day: '2026-12-24' })], { day: '2026-12-24' }),
    });
    await title('Book a visit for a donor');
    await user.type(screen.getByRole('textbox', { name: "Donor's CNIC or name" }), 'Sara');
    await user.click(screen.getByRole('button', { name: 'Find donor' }));
    await user.click(await screen.findByRole('button', { name: 'Book for Sara Malik, CNIC 35202-*******-1' }));

    await title('Book a visit for Sara Malik');
    await user.click(await screen.findByRole('radio', { name: 'Thursday 24 December, 59 free' }));
    await user.click(screen.getByRole('radio', { name: '9:00 am, 4 left' }));
    await user.click(screen.getByRole('button', { name: 'Book this visit' }));
    // Back on the list of that day, where the new visit is.
    expect(await screen.findByRole('heading', { name: 'Thursday 24 December 2026' })).toBeVisible();
    expect(sent('POST /appointments')).toEqual([{ centreId: 'LHE', day: '2026-12-24', slot: '09:00', donorId: 'donor-1' }]);
  });
});

describe('the donation desk', () => {
  it('looks a typed or scanned code up, shows who it is, and checks them in with the card', async () => {
    const user = userEvent.setup();
    const { container, sent } = open('/desk', bank, {
      'POST /card/scan': scan(),
      'POST /appointments/visit-1/arrive': deskVisit({ status: 'ARRIVED', arrivedAt: '2026-12-22T05:27:00.000Z', checkedInWith: 'CARD', can: { ...nothingAllowed, undoArrive: true, defer: true } }),
    });
    await title('Donation desk');
    // A handheld scanner types the code and presses Enter.
    await user.type(screen.getByRole('textbox', { name: 'Card code' }), `${CODE.toLowerCase()}{Enter}`);
    expect(await screen.findByRole('heading', { name: 'Sara Malik' })).toBeVisible();
    expect(sent('POST /card/scan')).toEqual([{ code: CODE.toLowerCase() }]);
    expect(screen.getByText('Silver donor, 4 donations so far')).toBeVisible();
    // Enough to compare with the CNIC card in the donor's hand, and no more.
    expect(screen.getByText('35202-*******-1')).toBeVisible();
    expect(screen.getByText(/Can donate today/)).toBeVisible();
    expect(await faults(container)).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Check in' }));
    expect(await screen.findByText(/Checked in at .*, by card\. Next: record the donation/)).toBeVisible();
    expect(sent('POST /appointments/visit-1/arrive')).toEqual([{ code: CODE.toLowerCase() }]);

    await user.click(screen.getByRole('button', { name: 'Scan the next card' }));
    expect(screen.queryByRole('heading', { name: 'Sara Malik' })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Card code' })).toHaveValue('');
  });

  it('offers the donor record and a booking when the donor has no visit', async () => {
    const user = userEvent.setup();
    open('/desk', bank, { 'POST /card/scan': scan({ visit: null }) });
    await user.type(await screen.findByRole('textbox', { name: 'Card code' }), `${CODE}{Enter}`);
    expect(await screen.findByText('No visit booked.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open the donor record' })).toHaveAttribute('href', '/donors/donor-1');
    expect(screen.getByRole('link', { name: 'Book a visit' })).toHaveAttribute('href', '/appointments/new?donor=donor-1');
  });

  it("says in the server's words why a card is refused, and shows nobody", async () => {
    const user = userEvent.setup();
    open('/desk', bank, { 'POST /card/scan': { status: 409, body: { error: 'This card was replaced by a newer one. Ask the donor to open "My card" again' } } });
    await user.type(await screen.findByRole('textbox', { name: 'Card code' }), `${CODE}{Enter}`);
    expect(await screen.findByRole('alert')).toHaveTextContent('This card was replaced by a newer one');
    expect(screen.queryByText('Their visit')).not.toBeInTheDocument();
  });

  it('asks for a code instead of sending an empty one', async () => {
    const user = userEvent.setup();
    const { lines } = open('/desk', bank, {});
    await user.click(await screen.findByRole('button', { name: 'Look up this card' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Scan a card, or type its code into the box');
    expect(lines()).not.toContain('POST /card/scan');
  });

  it('leaves the camera off until it is asked for, and points to the box when there is no camera', async () => {
    const user = userEvent.setup();
    open('/desk', bank, {});
    // jsdom has no camera, like an old desktop PC.
    await user.click(await screen.findByRole('button', { name: 'Scan with the camera' }));
    expect(await screen.findByText('This device has no camera the browser can use. Use the box below.')).toBeVisible();
  });

  it('says how to allow the camera when the browser blocks it', async () => {
    const user = userEvent.setup();
    const asked = vi.fn(() => Promise.reject(new DOMException('Permission denied', 'NotAllowedError')));
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: asked } });
    try {
      open('/desk', bank, {});
      await screen.findByRole('button', { name: 'Scan with the camera' });
      // Opening the screen alone must not ask for the camera.
      expect(asked).not.toHaveBeenCalled();
      await user.click(screen.getByRole('button', { name: 'Scan with the camera' }));
      expect(await screen.findByText(/The browser is not allowed to use the camera/)).toBeVisible();
      expect(asked).toHaveBeenCalledWith({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    } finally {
      Reflect.deleteProperty(navigator, 'mediaDevices');
    }
  });
});

// ------------------------------------------------------------ The donor card

/** Draws a QR pattern as a picture in memory, the way a camera would see it, and reads it back. */
function readBack(text: string): string | undefined {
  const matrix = qrMatrix(text);
  const scale = 4;
  const edge = 4;
  const size = (matrix.length + edge * 2) * scale;
  const pixels = new Uint8ClampedArray(size * size * 4).fill(255);
  matrix.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (!dark) return;
      for (let dy = 0; dy < scale; dy += 1) {
        for (let dx = 0; dx < scale; dx += 1) {
          const at = (((y + edge) * scale + dy) * size + (x + edge) * scale + dx) * 4;
          pixels[at] = pixels[at + 1] = pixels[at + 2] = 0;
        }
      }
    }),
  );
  return jsQR(pixels, size, size)?.data;
}

describe('My donor card', () => {
  it('shows what a stranger may read, and keeps the code itself out of the text', async () => {
    const { container } = open('/card', sara, { 'GET /card': card() });
    const sheet = within(await screen.findByRole('article', { name: 'Donor card' }));
    expect(sheet.getByText('Sara Malik')).toBeVisible();
    expect(sheet.getByText('B+')).toBeVisible();
    expect(sheet.getByText('Silver donor')).toBeVisible();
    expect(sheet.getByText('0123-4567')).toBeVisible();
    // The picture has a name that says what it is for, not what is inside it.
    expect(sheet.getByRole('img', { name: 'The code of your donor card, for the staff at the donation desk to scan' })).toBeVisible();
    expect(container).not.toHaveTextContent('PCBB1.');
    expect(container).not.toHaveTextContent('35202');
    expect(screen.getByText('This card has not been scanned yet.')).toBeVisible();
    expect(await faults(container)).toEqual([]);
  });

  it('draws a code that the desk scanner reads back exactly', () => {
    expect(readBack(CODE)).toBe(CODE);
    // 29 squares a side: large squares that a phone camera reads easily.
    expect(qrMatrix(CODE)).toHaveLength(29);
  });

  it('tells the donor when the card was last scanned', async () => {
    open('/card', sara, { 'GET /card': card({ lastScannedAt: '2026-12-22T05:27:00.000Z' }) });
    expect(await screen.findByText(/Last scanned at a desk: 22 Dec 2026/)).toBeVisible();
  });

  it('asks before replacing the card, then shows the new one', async () => {
    const user = userEvent.setup();
    const newer = card({ code: 'PCBB1.AAAAAAAAAAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBBBBB', reference: 'AAAA-AAAA' });
    const { lines } = open('/card', sara, { 'GET /card': card(), 'POST /card/replace': newer });
    await user.click(await screen.findByRole('button', { name: 'Get a new card' }));
    const question = within(screen.getByRole('group', { name: 'Replace your card?' }));
    await user.click(question.getByRole('button', { name: 'Keep this card' }));
    expect(lines()).not.toContain('POST /card/replace');

    await user.click(screen.getByRole('button', { name: 'Get a new card' }));
    await user.click(screen.getByRole('button', { name: 'Yes, give me a new card' }));
    expect(await screen.findByText('This is your new card. The old one no longer works.')).toBeVisible();
    expect(screen.getByText('AAAA-AAAA')).toBeVisible();
    expect(screen.queryByText('0123-4567')).not.toBeInTheDocument();
  });

  it('prints on request', async () => {
    const user = userEvent.setup();
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    open('/card', sara, { 'GET /card': card() });
    await user.click(await screen.findByRole('button', { name: 'Print the card' }));
    expect(print).toHaveBeenCalledOnce();
  });
});

// ------------------------------------------------------------------- Rewards

describe('My rewards', () => {
  it('shows the level, how far the next one is, and where the points came from', async () => {
    const { container } = open('/rewards', sara, { 'GET /rewards': rewards() });
    expect(await screen.findByRole('heading', { level: 2, name: 'Silver donor' })).toBeVisible();
    const bar = screen.getByRole('progressbar', { name: 'Progress towards Gold donor' });
    expect(bar).toHaveAttribute('aria-valuenow', '40');
    expect(bar).toHaveAttribute('aria-valuetext', '180 points to go');
    expect(screen.getByText(/about 2 more donations/)).toBeVisible();

    const statement = within(screen.getByRole('table'));
    expect(statement.getAllByRole('row')).toHaveLength(5);
    expect(statement.getByRole('row', { name: /Total 420/ })).toBeVisible();
    expect(await faults(container)).toEqual([]);
  });

  it('says which badges are earned in words, not by colour alone', async () => {
    open('/rewards', sara, { 'GET /rewards': rewards() });
    expect(await screen.findByRole('heading', { name: /Badges.*2 of 4 earned/ })).toBeVisible();
    const tile = (name: string) => screen.getByRole('heading', { level: 3, name }).closest('li')!;
    expect(tile('Three donations')).toHaveTextContent('Earned on 10 Mar 2026');
    expect(tile('Five donations')).toHaveTextContent('Not yet: 4 of 5');
    expect(tile('Card carrier')).toHaveTextContent(/Not yet$/);
  });

  it('gives a certificate to print once there is a donation to thank for', async () => {
    const user = userEvent.setup();
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    open('/rewards', sara, { 'GET /rewards': rewards() });
    const sheet = await screen.findByRole('article', { name: 'Certificate of appreciation' });
    expect(sheet).toHaveTextContent('Sara Malik');
    expect(sheet).toHaveTextContent('for giving blood 4 times, and reaching the level of Silver donor on 10 Mar 2026');
    await user.click(screen.getByRole('button', { name: 'Print the certificate' }));
    expect(print).toHaveBeenCalledOnce();
  });

  it('welcomes a new donor without a certificate or an empty table', async () => {
    const fresh = rewards({
      points: 0, donations: 0, history: [], level: { id: 'NEW', name: 'New donor', points: 0, reachedOn: null },
      next: { id: 'BRONZE', name: 'Bronze donor', points: 100, pointsToGo: 100 },
    });
    open('/rewards', sara, { 'GET /rewards': fresh });
    expect(await screen.findByText('No points yet. Your first donation brings 100.')).toBeVisible();
    expect(screen.getByText('Your first certificate comes with your first donation.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Print the certificate' })).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('thanks a donor at the highest level without inventing another step', async () => {
    open('/rewards', sara, { 'GET /rewards': rewards({ points: 2600, level: { id: 'DIAMOND', name: 'Diamond donor', points: 2500, reachedOn: '2026-08-01' }, next: null }) });
    expect(await screen.findByText(/This is the highest level/)).toBeVisible();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('never pushes: no ranking, no streak, nothing that runs out', async () => {
    open('/rewards', sara, { 'GET /rewards': rewards() });
    const page = await screen.findByRole('main');
    await screen.findByRole('heading', { name: 'My rewards' });
    expect(page).not.toHaveTextContent(/\brank|leaderboard|streak|expire|hurry|days left/i);
    expect(page).toHaveTextContent('Points never run out');
  });
});

// ------------------------------------------------------- Words and the calendar

describe('how days and times are worded', () => {
  it('uses the 12-hour clock', () => {
    expect(timeText('09:00')).toBe('9:00 am');
    expect(timeText('12:00')).toBe('12:00 pm');
    expect(timeText('16:30')).toBe('4:30 pm');
  });

  it('puts Monday in the first column of the calendar and Sunday in the last', () => {
    expect(weekColumn('2026-12-21')).toBe(0);
    expect(weekColumn('2026-12-27')).toBe(6);
  });

  it('steps over the end of a month and a year', () => {
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDay('2027-01-01', -1)).toBe('2026-12-31');
  });

  it('writes a calendar file with the right moment, the place and a reminder', () => {
    const file = calendarFile(visit(), new Date('2026-12-22T04:00:00.000Z'));
    const lines = file.split('\r\n');
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(lines).toContain('UID:visit-1@pcbb');
    // Half past ten in Pakistan is half past five in universal time. Half an hour long.
    expect(lines).toContain('DTSTART:20261224T053000Z');
    expect(lines).toContain('DTEND:20261224T060000Z');
    expect(lines).toContain('SUMMARY:Blood donation at PCBB Lahore Centre');
    // Commas mean something in a calendar file, so the ones in the address are escaped.
    expect(lines).toContain('LOCATION:22 Canal Road\\, Gulberg\\, Lahore');
    expect(lines).toContain('TRIGGER:-PT3H');
    expect(file).not.toContain('35202');
  });
});
