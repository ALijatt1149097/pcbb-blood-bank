// Tests for the public blood appeals: the board anyone can read, the page
// of one appeal as each kind of person meets it, the form, "my appeals" and
// the blood bank's overview. A stand-in answers for the API, so these check
// what the screens show and send. The rules themselves (who may see a phone
// number, who may offer) are tested where they live: app/api/src/appeals.test.ts.
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { User } from '../api';
import { App } from '../App';
import { AuthProvider } from '../auth';
import { AppealsNote } from '../components/appeals';
import { aGroup, neededByText, shareText, timeAgo } from '../lib/appeals';
import type { Appeal, AppealBoard, AppealDetail, AppealOptions, AppealViewer, ManagedAppeal, MatchingDonors, MyAppeals } from '../lib/appeals';
import { today } from '../lib/format';

// ------------------------------------------------------------- Made-up data

const person = (role: User['role'], fullName: string, hospital: string | null = null): User => ({
  id: `user-${role}`, email: `${role.toLowerCase()}@example.com`, fullName, role, hospital, nadraVerified: role === 'DONOR',
});
const donor = person('DONOR', 'Sara Malik');
const ward = person('HOSPITAL_STAFF', 'Hina Ward', 'City General Hospital');
const bank = person('BANK_STAFF', 'Bilal Bank');
const auditor = person('AUDITOR', 'Asad Auditor');
const lab = person('LAB_TECH', 'Lubna Lab');

/** An appeal as the public gets it. The date is today, whatever day the tests run on. */
const appeal = (over: Partial<Appeal> = {}): Appeal => ({
  id: 'a1', number: 'APL-2026-000016', bloodGroup: 'AB-', unitsNeeded: 3, unitsDonated: 0, unitsStillNeeded: 3, urgency: 'EMERGENCY',
  reason: 'TRAUMA', neededBy: today(), hospitalName: 'City General Hospital', city: 'Lahore', postedBy: 'HOSPITAL', checkedByBank: false, donorsOffered: 1,
  takingOffers: true, state: 'OPEN', postedAt: new Date(Date.now() - 20 * 60 * 1000).toISOString(), ...over,
});
const second = appeal({
  id: 'a2', number: 'APL-2026-000013', bloodGroup: 'B+', unitsNeeded: 2, unitsStillNeeded: 1, unitsDonated: 1, urgency: 'URGENT', reason: 'SURGERY',
  hospitalName: 'Rehman Medical Centre', city: 'Islamabad', postedBy: 'PERSON', donorsOffered: 0,
});
const board = (items: Appeal[] = [appeal(), second]): AppealBoard => ({
  total: items.length, page: 1, pageSize: 20, open: 12, cities: [{ city: 'Islamabad', open: 3 }, { city: 'Lahore', open: 4 }], items,
});

const nothing: AppealViewer['can'] = { edit: false, close: false, withdraw: false, decline: false, askDonors: false, report: false, remove: false, restore: false };
const viewer = (over: Partial<AppealViewer> = {}): AppealViewer => ({
  isOwner: false, offer: null, canOffer: true, whyNot: null, contact: null, offers: null, directRequestsLeft: null, reported: false,
  removeNote: null, request: null, moderation: null, can: { ...nothing, report: true }, ...over,
});
const page = (who: AppealViewer | null, over: Partial<Appeal> = {}): AppealDetail => ({ ...appeal(over), viewer: who });

const contact = { name: 'Blood desk', phone: '042-5550142', note: 'Emergency department. Say you came for the PCBB appeal.' };
const offered = viewer({ offer: { status: 'OFFERED', direct: false, at: new Date().toISOString() }, canOffer: false, contact, can: { ...nothing, withdraw: true, report: true } });

const owner = viewer({
  isOwner: true, canOffer: false, directRequestsLeft: 9,
  offers: [
    { id: 'o1', status: 'OFFERED', direct: false, at: new Date().toISOString(), name: 'Kiran Farooq', bloodGroup: 'A-', city: 'Lahore', phone: '0321-3304429' },
    { id: 'o2', status: 'INVITED', direct: true, at: new Date().toISOString(), name: null, bloodGroup: 'O-', city: 'Karachi', phone: null },
  ],
  can: { ...nothing, edit: true, close: true, askDonors: true },
});
const matches: MatchingDonors = {
  canAsk: true, whyNot: null, total: 7,
  donors: ['Lahore', 'Lahore', 'Karachi', 'Multan', 'Quetta', 'Sukkur', 'Gilgit'].map((city, n) => ({
    handle: `handle-${n}`, bloodGroup: n % 2 ? 'O-' : 'AB-', city, sameCity: city === 'Lahore', sameGroup: n % 2 === 0, experience: n === 0 ? 'REGULAR' : 'NEW',
  })),
};

const options = (over: Partial<AppealOptions> = {}): AppealOptions => ({
  canPost: true, whyNot: null, kind: 'PERSON', name: 'Sara Malik', ownHospital: null, phone: '0300-1112223',
  hospitals: [{ id: 'h1', name: 'City General Hospital', city: 'Lahore' }, { id: 'h2', name: 'Rehman Medical Centre', city: 'Islamabad' }],
  cities: ['Islamabad', 'Karachi', 'Lahore'], requests: [], limits: { maxUnits: 10, maxDaysAhead: 14, maxOpen: 2, daysShownAfter: 2 }, ...over,
});

// ------------------------------------------------------- A stand-in for the API

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
type Answer = unknown | ((body: Record<string, unknown>) => unknown);

/**
 * Answers the app's calls from a table of "METHOD /path" lines. An answer of
 * the form { status, body } is sent as that error. Every call is kept, so a
 * test can look at what was asked for and what a form sent.
 */
function fakeApi(user: User | null, routes: Record<string, Answer>) {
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

function open(path: string, user: User | null, routes: Record<string, Answer> = {}) {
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

/** The machine check for accessibility faults. Colour contrast is measured in a real browser instead. */
async function faults(container: HTMLElement) {
  const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  return results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
}

afterEach(() => vi.unstubAllGlobals());

// ------------------------------------------------------------ The public board

describe('The public board of appeals', () => {
  it('shows the open appeals to a visitor who is not signed in', async () => {
    const { lines } = open('/appeals', null, { 'GET /appeals': board() });

    expect(await screen.findByRole('heading', { level: 1, name: 'People who need blood now' })).toBeVisible();
    const first = await screen.findByRole('link', { name: /3 bags of AB- at City General Hospital/ });
    expect(first).toHaveAttribute('href', '/appeals/a1');
    const row = first.closest('li')!;
    expect(row).toHaveTextContent('Emergency');
    expect(row).toHaveTextContent('needed by today');
    expect(row).toHaveTextContent('1 donor has offered');
    // A bag was already given for the second one: the row says what is still missing.
    expect(screen.getByRole('link', { name: /1 bag of B\+ at Rehman Medical Centre/ })).toBeVisible();
    expect(screen.getByText('12')).toBeVisible();
    // Reading the board asks for nothing that needs a login. (/public/site is
    // the site-wide announcement, which every visitor may read.)
    expect(lines().filter((line) => !['GET /auth/session', 'GET /appeals', 'GET /public/site'].includes(line))).toEqual([]);
  });

  it('is in the public menu, marked as the page you are on', async () => {
    open('/appeals', null, { 'GET /appeals': board() });
    const link = await within(screen.getByRole('banner')).findByRole('link', { name: 'Blood appeals' });
    expect(link).toHaveAttribute('aria-current', 'page');
  });

  it('asks the API for the appeals a donor of the chosen blood group can help with', async () => {
    const user = userEvent.setup();
    const { lines } = open('/appeals', null, { 'GET /appeals': board(), 'GET /appeals?donorGroup=O-': board([appeal()]) });

    await user.selectOptions(await screen.findByLabelText('Your blood group'), 'O-');
    await waitFor(() => expect(lines()).toContain('GET /appeals?donorGroup=O-'));
    expect(await screen.findByText(/1 appeal an O- donor can help with/)).toBeVisible();
  });

  it('filters by city and by how urgent, and lists only cities that have an appeal', async () => {
    const user = userEvent.setup();
    const { lines } = open('/appeals', null, { 'GET /appeals': board(), 'GET /appeals?city=Lahore': board([appeal()]), 'GET /appeals?city=Lahore&urgency=EMERGENCY': board([appeal()]) });

    const city = await screen.findByLabelText('City');
    await waitFor(() => expect(within(city).getAllByRole('option').map((o) => o.textContent)).toEqual(['All cities', 'Islamabad (3)', 'Lahore (4)']));
    await user.selectOptions(city, 'Lahore');
    await user.selectOptions(screen.getByLabelText('How urgent'), 'EMERGENCY');
    await waitFor(() => expect(lines()).toContain('GET /appeals?city=Lahore&urgency=EMERGENCY'));
  });

  it('says so plainly when no appeal fits the filters, and offers a way back', async () => {
    const user = userEvent.setup();
    open('/appeals?city=Lahore', null, { 'GET /appeals?city=Lahore': board([]), 'GET /appeals': board() });

    expect(await screen.findByText('No open appeal matches')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Clear the filters' }));
    expect(await screen.findByRole('link', { name: /3 bags of AB-/ })).toBeVisible();
  });

  it('sends a visitor who wants to post to the sign-in page first', async () => {
    const board1 = open('/appeals', null, { 'GET /appeals': board() });
    expect(await screen.findByRole('link', { name: /Post an appeal/ })).toHaveAttribute('href', '/appeals/new');
    board1.unmount();

    // The form is behind the login: a visitor who follows the link is asked to sign in.
    const { lines } = open('/appeals/new', null, {});
    expect(await screen.findByLabelText('Password')).toBeVisible();
    expect(lines().some((line) => line.includes('/appeals/options'))).toBe(false);
  });

  it('has no accessibility faults, with one h1 and headings in order', async () => {
    const { container } = open('/appeals', null, { 'GET /appeals': board() });
    await screen.findByRole('link', { name: /3 bags of AB-/ });
    expect(await faults(container)).toEqual([]);
    const levels = screen.getAllByRole('heading').map((h) => Number(h.tagName.slice(1)));
    expect(levels.filter((level) => level === 1)).toHaveLength(1);
  });
});

// ---------------------------------------------------------------- One appeal

describe('The page of one appeal', () => {
  it('shows a visitor where and when, who can give, and no way to reach anyone', async () => {
    const { container } = open('/appeals/a1', null, { 'GET /appeals/a1': page(null) });

    expect(await screen.findByRole('heading', { level: 1, name: 'AB- blood needed' })).toBeVisible();
    expect(screen.getByText('3 bags for a patient in Lahore')).toBeVisible();
    expect(screen.getByText('Posted by the hospital')).toBeVisible();
    const givers = screen.getByRole('list', { name: 'Blood groups that suit an AB- patient' });
    expect(within(givers).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['A-', 'B-', 'AB-', 'O-']);
    // A visitor is asked to sign in. There is no phone link anywhere on the page.
    expect(screen.getByRole('link', { name: 'Sign in to offer' })).toHaveAttribute('href', '/login');
    expect(container.querySelector('a[href^="tel:"]')).toBeNull();
    expect(screen.queryByRole('button', { name: /Report/ })).toBeNull();
  });

  it('lets anyone pass the appeal on by WhatsApp, with no name or number in the message', async () => {
    open('/appeals/a1', null, { 'GET /appeals/a1': page(null) });
    const link = await screen.findByRole('link', { name: /WhatsApp/ });
    const text = decodeURIComponent(link.getAttribute('href')!.replace('https://wa.me/?text=', ''));
    expect(text).toContain('AB-');
    expect(text).toContain('City General Hospital, Lahore');
    // The short link: it lets WhatsApp show a title and a picture, and leads to this page.
    expect(text).toContain('/s/a1');
    expect(text).not.toMatch(/\d{4}-\d{7}/);
  });

  it('asks a donor to agree to share numbers before the offer is sent, then shows who to phone', async () => {
    const user = userEvent.setup();
    const { sent } = open('/appeals/a1', donor, { 'GET /appeals/a1': page(viewer()), 'POST /appeals/a1/offers': page(offered, { donorsOffered: 2 }) });

    await user.click(await screen.findByRole('button', { name: 'I can donate' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Tick the box first');
    expect(sent('POST /appeals/a1/offers')).toEqual([]);

    await user.click(screen.getByRole('checkbox', { name: /Share my name and phone number/ }));
    await user.click(screen.getByRole('button', { name: 'I can donate' }));
    expect(await screen.findByRole('heading', { name: 'You offered to donate' })).toBeVisible();
    expect(sent('POST /appeals/a1/offers')).toEqual([{ agree: true }]);
    expect(screen.getByText('Blood desk')).toBeVisible();
    expect(screen.getByRole('link', { name: /042-5550142/ })).toHaveAttribute('href', 'tel:0425550142');
    expect(screen.getByText(/Emergency department/)).toBeVisible();
  });

  it('lets a donor take the offer back', async () => {
    const user = userEvent.setup();
    const { sent } = open('/appeals/a1', donor, { 'GET /appeals/a1': page(offered), 'POST /appeals/a1/offers/withdraw': page(viewer()) });

    await user.click(await screen.findByRole('button', { name: 'I cannot donate after all' }));
    expect(await screen.findByText(/Your offer was taken back/)).toBeVisible();
    expect(sent('POST /appeals/a1/offers/withdraw')).toHaveLength(1);
    expect(screen.queryByText('042-5550142')).toBeNull();
  });

  it('tells a donor who cannot give why, in the words the server sent', async () => {
    open('/appeals/a1', donor, { 'GET /appeals/a1': page(viewer({ canOffer: false, whyNot: 'Your blood group (B+) cannot be given to an AB- patient' })) });
    expect(await screen.findByText('Your blood group (B+) cannot be given to an AB- patient.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'I can donate' })).toBeNull();
  });

  it('shows a donor who was asked directly the request, with yes and no', async () => {
    const user = userEvent.setup();
    const asked = viewer({ offer: { status: 'INVITED', direct: true, at: new Date().toISOString() }, can: { ...nothing, decline: true, report: true } });
    const { sent } = open('/appeals/a1', donor, {
      'GET /appeals/a1': page(asked),
      'POST /appeals/a1/offers/decline': page(viewer({ offer: { status: 'DECLINED', direct: true, at: new Date().toISOString() } })),
    });

    expect(await screen.findByRole('heading', { name: 'You were asked to donate' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Yes, I can donate' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'No, I cannot' }));
    expect(await screen.findByText(/They were told that a donor cannot, not who/)).toBeVisible();
    expect(sent('POST /appeals/a1/offers/decline')).toHaveLength(1);
  });

  it('shows the owner the donors who offered, and keeps a donor who was only asked without a name', async () => {
    open('/appeals/a1', donor, { 'GET /appeals/a1': page(owner), 'GET /appeals/a1/donors': matches });

    const donors = await screen.findByRole('region', { name: 'Donors (2)' });
    expect(within(donors).getByText('Kiran Farooq')).toBeVisible();
    expect(within(donors).getByRole('link', { name: /0321-3304429/ })).toHaveAttribute('href', 'tel:03213304429');
    expect(within(donors).getByText('A donor in Karachi')).toBeVisible();
    expect(within(donors).getByText(/Asked directly, waiting for an answer/)).toBeVisible();
    // The owner does not offer on their own appeal, and does not report it.
    expect(screen.queryByRole('button', { name: 'I can donate' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Report this appeal/ })).toBeNull();
  });

  it('lets the owner say that a donor gave blood, with the day, and waits for the donor', async () => {
    const user = userEvent.setup();
    const waiting = { ...owner.offers![0]!, status: 'DONATED' as const, phone: null, gave: 'WAITING_FOR_DONOR' as const, donatedOn: today(), can: { gave: false, notNeeded: false, undo: true } };
    const after = { ...owner, offers: [waiting, owner.offers![1]!] };
    const { sent } = open('/appeals/a1', donor, {
      'GET /appeals/a1': page(owner), 'GET /appeals/a1/donors': matches,
      'POST /appeals/a1/offers/o1/mark': page(after, { unitsDonated: 1, unitsStillNeeded: 2 }),
    });

    await user.click(await screen.findByRole('button', { name: 'Gave blood' }));
    // Nothing is sent until the day is confirmed. Today is filled in.
    expect(sent('POST /appeals/a1/offers/o1/mark')).toEqual([]);
    expect(screen.getByLabelText('Day the blood was given')).toHaveValue(today());
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText("Saved. It goes on Kiran Farooq's record when they confirm it.")).toBeVisible();
    expect(sent('POST /appeals/a1/offers/o1/mark')).toEqual([{ status: 'DONATED', donatedOn: today() }]);
    expect(screen.getByText('1 of 3 bags found')).toBeVisible();
    expect(screen.getByText(/waiting for the donor to confirm/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeVisible();
  });

  it('lets the owner confirm a donor who says they gave blood, and offers no undo once it is on record', async () => {
    const user = userEvent.setup();
    const claims = { ...owner.offers![0]!, gave: 'WAITING_FOR_OWNER' as const, donatedOn: '2026-12-20', can: { gave: true, notNeeded: false, undo: false } };
    const recorded = { ...claims, status: 'DONATED' as const, phone: null, gave: 'RECORDED' as const, can: { gave: false, notNeeded: false, undo: false } };
    const { sent } = open('/appeals/a1', donor, {
      'GET /appeals/a1': page({ ...owner, offers: [claims] }), 'GET /appeals/a1/donors': matches,
      'POST /appeals/a1/offers/o1/mark': page({ ...owner, offers: [recorded] }, { unitsDonated: 1, unitsStillNeeded: 2 }),
    });

    expect(await screen.findByText(/Says they gave blood on 20 Dec 2026/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Not needed' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Yes, they gave blood' }));
    expect(await screen.findByText('Confirmed: Kiran Farooq gave blood. It is on their record.')).toBeVisible();
    // The donor named the day, so the owner is not asked for one.
    expect(sent('POST /appeals/a1/offers/o1/mark')).toEqual([{ status: 'DONATED' }]);
    expect(screen.getByText(/Gave blood on 20 Dec 2026, confirmed by the donor/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('asks a donor to confirm a donation, and shows it on their record afterwards', async () => {
    const user = userEvent.setup();
    const at = new Date().toISOString();
    const asked = viewer({
      offer: { status: 'DONATED', direct: false, at, gave: { state: 'WAITING_FOR_DONOR', on: '2026-12-20', gift: false, problem: null } },
      canOffer: false, can: { ...nothing, confirmGave: true, denyGave: true },
    });
    const done = viewer({ offer: { status: 'DONATED', direct: false, at, gave: { state: 'RECORDED', on: '2026-12-20', gift: true, problem: null } }, canOffer: false });
    const { sent, container } = open('/appeals/a1', donor, { 'GET /appeals/a1': page(asked), 'POST /appeals/a1/offers/gave': page(done) });

    expect(await screen.findByRole('heading', { name: 'Did you give blood?' })).toBeVisible();
    expect(screen.getByText(/says you gave blood on 20 Dec 2026/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'No, I did not' })).toBeVisible();
    expect((await axe.run(container)).violations).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Yes, I gave blood' }));
    expect(await screen.findByRole('heading', { name: 'You gave blood for this appeal' })).toBeVisible();
    expect(sent('POST /appeals/a1/offers/gave')).toEqual([{ confirm: true }]);
    expect(screen.getByText(/Your donation on 20 Dec 2026 is on your record/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Your thank-you gift' })).toHaveAttribute('href', '/gifts');
  });

  it('lets a donor answer that they did not give blood', async () => {
    const user = userEvent.setup();
    const at = new Date().toISOString();
    const gave = { state: 'WAITING_FOR_DONOR' as const, on: today(), gift: false, problem: null };
    const asked = viewer({ offer: { status: 'DONATED', direct: false, at, gave }, canOffer: false, can: { ...nothing, confirmGave: true, denyGave: true } });
    const denied = viewer({ offer: { status: 'DONATED', direct: false, at, gave: { ...gave, state: 'DONOR_SAYS_NO' } }, canOffer: false, can: { ...nothing, confirmGave: true } });
    const { sent } = open('/appeals/a1', donor, { 'GET /appeals/a1': page(asked), 'POST /appeals/a1/offers/not-given': page(denied) });

    await user.click(await screen.findByRole('button', { name: 'No, I did not' }));
    expect(await screen.findByText(/You answered that you did not give blood/)).toBeVisible();
    expect(sent('POST /appeals/a1/offers/not-given')).toHaveLength(1);
    // A wrong press can be put right.
    expect(screen.getByRole('button', { name: 'I did give blood' })).toBeVisible();
  });

  it('lets a donor say first that they gave blood, and tells them why when it cannot go on record', async () => {
    const user = userEvent.setup();
    const at = new Date().toISOString();
    const can = { ...nothing, withdraw: true, sayGave: true };
    const said = viewer({
      offer: { status: 'OFFERED', direct: false, at, gave: { state: 'WAITING_FOR_OWNER', on: today(), gift: false, problem: null } },
      canOffer: false, contact, can: { ...nothing, takeBackGave: true },
    });
    const { sent, unmount } = open('/appeals/a1', donor, { 'GET /appeals/a1': page({ ...offered, can }), 'POST /appeals/a1/offers/gave': page(said) });

    await user.click(await screen.findByRole('button', { name: 'I gave blood' }));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByRole('heading', { name: 'You said you gave blood' })).toBeVisible();
    expect(sent('POST /appeals/a1/offers/gave')).toEqual([{ confirm: true, donatedOn: today() }]);
    expect(screen.getByRole('button', { name: 'Take it back' })).toBeVisible();
    unmount();

    const problem = 'Too soon after the last donation. Eligible again on 2027-03-01. This donation was not put on your record. Please speak to the blood bank, who can put it right';
    open('/appeals/a1', donor, {
      'GET /appeals/a1': page(viewer({ offer: { status: 'DONATED', direct: false, at, gave: { state: 'NOT_RECORDED', on: today(), gift: false, problem } }, canOffer: false })),
    });
    expect(await screen.findByText(problem)).toBeVisible();
  });

  it('lists matching donors to ask directly without a name, a few first, and sends only the handle', async () => {
    const user = userEvent.setup();
    const { sent } = open('/appeals/a1', donor, { 'GET /appeals/a1': page(owner), 'GET /appeals/a1/donors': matches, 'POST /appeals/a1/donors/ask': page(owner) });

    const panel = await screen.findByRole('region', { name: 'Ask a donor directly' });
    await within(panel).findByText('Donor in Karachi');
    expect(within(panel).getAllByRole('listitem')).toHaveLength(5);
    expect(within(panel).getAllByText('Donor in Lahore')).toHaveLength(2);
    expect(within(panel).getByText(/Regular donor · same blood group/)).toBeVisible();

    await user.click(within(panel).getByRole('button', { name: 'Show 2 more' }));
    expect(within(panel).getAllByRole('listitem')).toHaveLength(7);

    await user.click(within(panel).getByRole('button', { name: 'Ask this O- donor in Multan' }));
    expect(await screen.findByText(/Your request was sent/)).toBeVisible();
    expect(sent('POST /appeals/a1/donors/ask')).toEqual([{ handle: 'handle-3' }]);
  });

  it('asks the owner how it ended before an appeal is closed', async () => {
    const user = userEvent.setup();
    const closed = viewer({ isOwner: true, canOffer: false, offers: [], can: nothing });
    const { sent } = open('/appeals/a1', donor, {
      'GET /appeals/a1': page(owner), 'GET /appeals/a1/donors': matches, 'POST /appeals/a1/close': page(closed, { state: 'FULFILLED', takingOffers: false }),
    });

    await user.click(await screen.findByRole('button', { name: 'Close this appeal…' }));
    expect(sent('POST /appeals/a1/close')).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Yes, the blood was found' }));
    expect(await screen.findByText(/Closed: the blood was found/)).toBeVisible();
    expect(sent('POST /appeals/a1/close')).toEqual([{ outcome: 'FULFILLED' }]);
    // An appeal that has ended is not passed on any more.
    expect(screen.queryByRole('link', { name: /WhatsApp/ })).toBeNull();
  });

  it('lets the owner change the number of bags', async () => {
    const user = userEvent.setup();
    const { sent } = open('/appeals/a1', donor, {
      'GET /appeals/a1': page(owner), 'GET /appeals/a1/donors': matches, 'PATCH /appeals/a1': page(owner, { unitsNeeded: 5, unitsStillNeeded: 5 }),
    });

    const bagsNeeded = await screen.findByLabelText('Bags needed');
    await user.clear(bagsNeeded);
    await user.type(bagsNeeded, '5');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Saved.')).toBeVisible();
    expect(sent('PATCH /appeals/a1')).toEqual([{ unitsNeeded: 5, urgency: 'EMERGENCY', neededBy: today() }]);
  });

  it('takes a report from a signed-in person, and asks what is wrong first', async () => {
    const user = userEvent.setup();
    const { sent } = open('/appeals/a1', donor, { 'GET /appeals/a1': page(viewer()), 'POST /appeals/a1/report': page(viewer({ reported: true, can: nothing })) });

    await user.click(await screen.findByRole('button', { name: /Something wrong\? Report this appeal/ }));
    await user.click(screen.getByRole('button', { name: 'Send report' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose what is wrong');

    await user.selectOptions(screen.getByLabelText('What is wrong with this appeal?'), 'ASKS_FOR_MONEY');
    await user.type(screen.getByLabelText(/Anything to add/), 'Asked me for a fee');
    await user.click(screen.getByRole('button', { name: 'Send report' }));
    expect(await screen.findByText(/Your report went to the blood bank/)).toBeVisible();
    expect(sent('POST /appeals/a1/report')).toEqual([{ reason: 'ASKS_FOR_MONEY', note: 'Asked me for a fee' }]);
  });

  it('shows the blood bank who posted it, a masked number and the reports, and wants a reason to take it down', async () => {
    const user = userEvent.setup();
    const moderation = {
      postedByName: 'Noor Butt', contactPhone: '0347-*****63', removedBy: null, closedAt: null,
      reports: [{ reason: 'WRONG_DETAILS', note: 'The hospital says it has no such patient.', at: new Date().toISOString() }],
    };
    const staff = viewer({ canOffer: false, moderation, can: { ...nothing, remove: true } });
    const removed = viewer({ canOffer: false, removeNote: 'No such patient at this hospital', moderation: { ...moderation, removedBy: 'Bilal Bank' }, can: { ...nothing, restore: true } });
    const { sent, container } = open('/appeals/a1', bank, { 'GET /appeals/a1': page(staff), 'POST /appeals/a1/remove': page(removed, { state: 'REMOVED', takingOffers: false }) });

    const panel = await screen.findByRole('region', { name: 'For the blood bank' });
    expect(within(panel).getByText('Noor Butt')).toBeVisible();
    expect(within(panel).getByText('0347-*****63')).toBeVisible();
    expect(within(panel).getByText(/The hospital says it has no such patient/)).toBeVisible();
    expect(container.querySelector('a[href^="tel:"]')).toBeNull();
    // Staff look after the board. They are not offered the donor's button.
    expect(screen.queryByRole('button', { name: 'I can donate' })).toBeNull();

    await user.click(within(panel).getByRole('button', { name: 'Take this appeal down' }));
    expect(await within(panel).findByRole('alert')).toHaveTextContent('Give a short reason');
    expect(sent('POST /appeals/a1/remove')).toEqual([]);

    await user.type(within(panel).getByLabelText('Reason for taking it down'), 'No such patient at this hospital');
    await user.click(within(panel).getByRole('button', { name: 'Take this appeal down' }));
    expect(await screen.findByText(/The appeal was taken down/)).toBeVisible();
    expect(sent('POST /appeals/a1/remove')).toEqual([{ reason: 'No such patient at this hospital' }]);
    expect(screen.getByRole('button', { name: 'Put it back on the board' })).toBeVisible();
  });

  it('gives the auditor the same view with nothing to press', async () => {
    const moderation = { postedByName: 'Noor Butt', contactPhone: '0347-*****63', removedBy: null, closedAt: null, reports: [] };
    open('/appeals/a1', auditor, { 'GET /appeals/a1': page(viewer({ canOffer: false, moderation, can: nothing })) });

    const panel = await screen.findByRole('region', { name: 'For the blood bank' });
    expect(within(panel).getByText('Nobody has reported this appeal.')).toBeVisible();
    expect(within(panel).queryByRole('button')).toBeNull();
  });

  it('tells the owner why the blood bank took their appeal down', async () => {
    const mine = viewer({ isOwner: true, canOffer: false, offers: [], removeNote: 'Donors were asked for money', can: nothing });
    open('/appeals/a1', donor, { 'GET /appeals/a1': page(mine, { state: 'REMOVED', takingOffers: false }) });
    expect(await screen.findByText('The blood bank took this appeal down: Donors were asked for money')).toBeVisible();
  });

  it('says that an appeal is not on the board when the API does not have it', async () => {
    open('/appeals/gone', null, { 'GET /appeals/gone': { status: 404, body: { error: 'Appeal not found' } } });
    expect(await screen.findByRole('heading', { level: 1, name: 'This appeal is not on the board' })).toBeVisible();
    expect(screen.getByText(/It may have been taken down/)).toBeVisible();
    expect(screen.getByRole('link', { name: /All appeals/ })).toHaveAttribute('href', '/appeals');
  });

  it('has no accessibility faults as a visitor, a donor and the owner', async () => {
    const visitor = open('/appeals/a1', null, { 'GET /appeals/a1': page(null) });
    await screen.findByRole('heading', { level: 1 });
    expect(await faults(visitor.container)).toEqual([]);
    visitor.unmount();

    const asDonor = open('/appeals/a1', donor, { 'GET /appeals/a1': page(offered) });
    await screen.findByRole('heading', { name: 'You offered to donate' });
    expect(await faults(asDonor.container)).toEqual([]);
    asDonor.unmount();

    const asOwner = open('/appeals/a1', donor, { 'GET /appeals/a1': page(owner), 'GET /appeals/a1/donors': matches });
    await screen.findByText('Donor in Karachi');
    expect(await faults(asOwner.container)).toEqual([]);
  });
});

// ------------------------------------------------------------------ The form

describe('Posting an appeal', () => {
  it('checks the form before anything is sent, and names what is missing', async () => {
    const user = userEvent.setup();
    const { sent } = open('/appeals/new', donor, { 'GET /appeals/options': options() });

    await user.click(await screen.findByRole('button', { name: 'Post the appeal' }));
    expect(await screen.findByText("Choose the patient's blood group")).toBeVisible();
    expect(screen.getByText('Choose what the blood is needed for')).toBeVisible();
    expect(screen.getByText('Choose the hospital')).toBeVisible();
    expect(screen.getByText('Tick the box to confirm')).toBeVisible();
    expect(sent('POST /appeals')).toEqual([]);
  });

  it('posts for a person with the name from their CNIC, their own number, and no patient name asked', async () => {
    const user = userEvent.setup();
    const { sent } = open('/appeals/new', donor, {
      'GET /appeals/options': options(),
      'POST /appeals': page(viewer({ isOwner: true, canOffer: false, offers: [], can: { ...nothing, edit: true, close: true } }), { id: 'new1', bloodGroup: 'O+' }),
      'GET /appeals/new1': page(viewer({ isOwner: true, canOffer: false, offers: [], can: { ...nothing, edit: true, close: true } }), { id: 'new1', bloodGroup: 'O+' }),
    });

    expect(await screen.findByText('Sara Malik')).toBeVisible();
    expect(screen.queryByLabelText(/patient.*name/i)).toBeNull();
    expect(screen.getByLabelText('Mobile number donors should phone')).toHaveValue('0300-1112223');

    await user.selectOptions(screen.getByLabelText("Patient's blood group"), 'O+');
    await user.clear(screen.getByLabelText('Bags needed'));
    await user.type(screen.getByLabelText('Bags needed'), '2');
    await user.click(screen.getByRole('radio', { name: /Emergency/ }));
    await user.selectOptions(screen.getByLabelText('What is the blood needed for?'), 'SURGERY');
    await user.selectOptions(screen.getByLabelText('Which hospital is the patient in?'), 'h1');
    await user.type(screen.getByLabelText(/Where to come/), 'Ward 4');
    await user.click(screen.getByRole('checkbox', { name: /These details are true/ }));
    await user.click(screen.getByRole('button', { name: 'Post the appeal' }));

    expect(await screen.findByText(/Your appeal is on the board/)).toBeVisible();
    expect(sent('POST /appeals')).toEqual([{
      bloodGroup: 'O+', unitsNeeded: 2, urgency: 'EMERGENCY', reason: 'SURGERY', neededBy: today(), hospitalId: 'h1', hospitalName: null, city: null,
      requestId: null, contactName: null, contactPhone: '0300-1112223', contactNote: 'Ward 4', confirm: true,
    }]);
  });

  it('refuses a phone number typed where the hospital name goes', async () => {
    const user = userEvent.setup();
    const { sent } = open('/appeals/new', donor, { 'GET /appeals/options': options() });

    await user.selectOptions(await screen.findByLabelText('Which hospital is the patient in?'), screen.getByRole('option', { name: /Another hospital/ }));
    await user.type(screen.getByLabelText('Name of the hospital'), 'Call 03001234567');
    await user.click(screen.getByRole('button', { name: 'Post the appeal' }));
    expect(await screen.findByText(/Do not put a phone number here/)).toBeVisible();
    expect(sent('POST /appeals')).toEqual([]);
  });

  it('fills the form from the hospital request it is for', async () => {
    const forWard = options({
      kind: 'HOSPITAL', name: 'Hina Ward', phone: null, ownHospital: { id: 'h1', name: 'City General Hospital', city: 'Lahore' },
      requests: [{ id: 'req-1', number: 'REQ-2026-000009', bloodGroup: 'AB-', unitsRequested: 3, urgency: 'EMERGENCY', reason: 'TRAUMA', neededBy: today() }],
      limits: { maxUnits: 10, maxDaysAhead: 14, maxOpen: 20, daysShownAfter: 2 },
    });
    open('/appeals/new?request=req-1', ward, { 'GET /appeals/options': forWard });

    await waitFor(() => expect(screen.getByLabelText("Patient's blood group")).toHaveValue('AB-'));
    expect(screen.getByLabelText('Bags needed')).toHaveValue(3);
    expect(screen.getByRole('radio', { name: /Emergency/ })).toBeChecked();
    // A hospital posts for itself: there is no hospital to choose, and it names its own desk.
    expect(screen.queryByLabelText('Which hospital is the patient in?')).toBeNull();
    expect(screen.getByText(/The appeal will say it was posted by the hospital/)).toHaveTextContent('Where: City General Hospital, Lahore.');
    expect(screen.getByLabelText(/Who should the donor ask for/)).toBeVisible();
  });

  it('explains why an account cannot post, with no form', async () => {
    open('/appeals/new', donor, { 'GET /appeals/options': options({ canPost: false, whyNot: 'You already have 2 open appeals. Close one before you post another' }) });
    expect(await screen.findByText(/You already have 2 open appeals/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Post the appeal' })).toBeNull();
  });

  it('has no accessibility faults', async () => {
    const { container } = open('/appeals/new', donor, { 'GET /appeals/options': options() });
    await screen.findByRole('button', { name: 'Post the appeal' });
    expect(await faults(container)).toEqual([]);
  });
});

// --------------------------------------------------- My appeals and offers

describe('My appeals and offers', () => {
  const mine: MyAppeals = {
    canPost: true, openToRequests: true,
    posted: [appeal({ id: 'p1', bloodGroup: 'A+', hospitalName: 'City General Hospital', postedBy: 'PERSON' })],
    offers: [
      { status: 'INVITED', direct: true, at: new Date().toISOString(), appeal: second },
      { status: 'OFFERED', direct: false, at: new Date().toISOString(), appeal: appeal({ id: 'a3', bloodGroup: 'AB+', unitsNeeded: 1, unitsStillNeeded: 1, hospitalName: 'Canal Bank Hospital', city: 'Multan' }) },
    ],
  };

  it('puts the requests sent to the donor first, then their own appeals and offers', async () => {
    open('/appeals/mine', donor, { 'GET /appeals/mine': mine });

    const asked = await screen.findByRole('region', { name: 'Requests sent to you (1)' });
    expect(within(asked).getByRole('link', { name: /B\+ at Rehman Medical Centre/ })).toHaveAttribute('href', '/appeals/a2');
    expect(within(asked).getByText(/You were asked directly/)).toBeVisible();
    expect(within(screen.getByRole('region', { name: 'Appeals you posted (1)' })).getByRole('link', { name: /A\+ at City General Hospital/ })).toBeVisible();
    expect(within(screen.getByRole('region', { name: 'Your offers to donate (1)' })).getByRole('link', { name: /AB\+ at Canal Bank Hospital/ })).toBeVisible();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)[0]).toBe('Requests sent to you (1)');
  });

  it('puts a donation that waits for the donor\'s answer at the top of their offers', async () => {
    const waiting = { status: 'DONATED' as const, direct: false, at: new Date().toISOString(), gave: 'WAITING_FOR_DONOR' as const, appeal: appeal({ id: 'a4', bloodGroup: 'O-', hospitalName: 'Mayo Hospital' }) };
    open('/appeals/mine', donor, { 'GET /appeals/mine': { ...mine, offers: [...mine.offers, waiting] } });
    const offers = await screen.findByRole('region', { name: 'Your offers to donate (2)' });
    expect(within(offers).getAllByRole('link')[0]).toHaveAttribute('href', '/appeals/a4');
    expect(within(offers).getByText('They say you gave blood. Open it to confirm.')).toBeVisible();
  });

  it('lets a donor switch direct requests off and on', async () => {
    const user = userEvent.setup();
    const { sent } = open('/appeals/mine', donor, { 'GET /appeals/mine': mine, 'POST /appeals/availability': (body: Record<string, unknown>) => ({ openToRequests: body.open }) });

    const toggle = await screen.findByRole('switch', { name: 'Let people who need blood ask me directly' });
    expect(toggle).toBeChecked();
    await user.click(toggle);
    await waitFor(() => expect(toggle).not.toBeChecked());
    expect(screen.getByText('Off: nobody can send you a request.')).toBeVisible();
    expect(sent('POST /appeals/availability')).toEqual([{ open: false }]);
  });

  it('shows hospital staff their appeals without the donor switch', async () => {
    open('/appeals/mine', ward, { 'GET /appeals/mine': { canPost: true, openToRequests: null, posted: [appeal()], offers: [] } });
    expect(await screen.findByRole('link', { name: /AB- at City General Hospital/ })).toBeVisible();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('has no accessibility faults', async () => {
    const { container } = open('/appeals/mine', donor, { 'GET /appeals/mine': mine });
    await screen.findByRole('switch');
    expect(await faults(container)).toEqual([]);
  });
});

// -------------------------------------------------------- The blood bank

describe("The blood bank's overview of appeals", () => {
  const managed = (over: Partial<ManagedAppeal> = {}): ManagedAppeal => ({ ...appeal(), postedByName: 'Hina Ward', reports: 0, ...over });
  const list = (items: ManagedAppeal[]) => ({ total: items.length, page: 1, pageSize: 25, reported: 1, items });

  it('lists every open appeal with who posted it, and points to the reported ones', async () => {
    const { container } = open('/appeals/manage', bank, {
      'GET /appeals/manage?view=open&page=1': list([managed(), managed({ ...second, postedByName: 'Ahmed Rana', reports: 1 })]),
    });

    const table = await screen.findByRole('table');
    expect(within(table).getByRole('link', { name: 'APL-2026-000016' })).toHaveAttribute('href', '/appeals/a1');
    expect(within(table).getByText('Ahmed Rana')).toBeVisible();
    expect(within(table).getByText('Verified person')).toBeVisible();
    expect(screen.getByRole('button', { name: /Reported/ })).toHaveAttribute('aria-pressed', 'false');
    expect(await faults(container)).toEqual([]);
  });

  it('is open to the auditor, and closed to donors, hospitals and the lab', async () => {
    const forAuditor = open('/appeals/manage', auditor, { 'GET /appeals/manage?view=open&page=1': list([managed()]) });
    expect(await screen.findByRole('heading', { level: 1, name: 'Public appeals' })).toBeVisible();
    forAuditor.unmount();

    for (const who of [donor, ward, lab]) {
      const view = open('/appeals/manage', who, {});
      await waitFor(() => expect(view.lines()).toContain('GET /auth/session'));
      await waitFor(() => expect(screen.queryByRole('heading', { level: 1, name: 'Public appeals' })).toBeNull());
      expect(view.lines().some((line) => line.includes('/appeals/manage'))).toBe(false);
      view.unmount();
    }
  });
});

// ------------------------------------------------- The line on the dashboard

describe('The note about appeals on the dashboard', () => {
  function note(user: User, counts: unknown) {
    fakeApi(user, { 'GET /appeals/summary': counts });
    return render(
      <MemoryRouter>
        <AuthProvider>
          <AppealsNote />
        </AuthProvider>
      </MemoryRouter>,
    );
  }

  it('tells a donor before anything else that a donation waits for their answer', async () => {
    note(donor, { open: 12, emergencies: 2, forYou: { bloodGroup: 'B+', canHelp: 4, requests: 1, toConfirm: 1 }, mine: { open: 1, offersWaiting: 1, toConfirm: 2 } });
    expect(await screen.findByText('1 person says you gave blood for their appeal.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Confirm' })).toHaveAttribute('href', '/appeals/mine');
  });

  it('tells the person who posted an appeal that donors say they gave blood', async () => {
    note(donor, { open: 12, emergencies: 2, forYou: { bloodGroup: 'B+', canHelp: 4, requests: 1, toConfirm: 0 }, mine: { open: 1, offersWaiting: 1, toConfirm: 2 } });
    expect(await screen.findByText('2 donors say they gave blood for your appeal.')).toBeVisible();
  });

  it('tells a donor first about a request sent straight to them', async () => {
    note(donor, { open: 12, emergencies: 2, forYou: { bloodGroup: 'B+', canHelp: 4, requests: 1 }, mine: { open: 1, offersWaiting: 1 } });
    expect(await screen.findByText('1 person has asked you directly to donate blood.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Answer' })).toHaveAttribute('href', '/appeals/mine');
  });

  it('tells a donor how many people their blood could help', async () => {
    note(donor, { open: 12, emergencies: 2, forYou: { bloodGroup: 'B+', canHelp: 4, requests: 0 }, mine: { open: 0, offersWaiting: 0 } });
    expect(await screen.findByText('4 people need blood that you (B+) can give.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'See the appeals' })).toHaveAttribute('href', '/appeals?give=B%2B');
  });

  it('tells the blood bank about reports', async () => {
    note(bank, { open: 12, emergencies: 2, reported: 1 });
    expect(await screen.findByText('12 public appeals are open, and 1 has been reported.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Read the reports' })).toHaveAttribute('href', '/appeals/manage?view=reported');
  });

  it('stays silent for roles that have nothing to do with appeals', async () => {
    const { calls } = fakeApi(lab, {});
    const { container } = render(
      <MemoryRouter>
        <AuthProvider>
          <AppealsNote />
        </AuthProvider>
      </MemoryRouter>,
    );
    await waitFor(() => expect(calls.map((call) => call.line)).toContain('GET /auth/session'));
    expect(container).toBeEmptyDOMElement();
    expect(calls.some((call) => call.line.includes('/appeals'))).toBe(false);
  });
});

// ------------------------------------------------------------ Small helpers

describe('The words used for appeals', () => {
  it('writes "an" before A, AB and O groups and "a" before B', () => {
    expect(['A+', 'AB-', 'O-', 'B+'].map(aGroup)).toEqual(['an A+', 'an AB-', 'an O-', 'a B+']);
  });

  it('says today, tomorrow and yesterday instead of a date', () => {
    expect(neededByText('2026-12-22', '2026-12-22')).toBe('today');
    expect(neededByText('2026-12-23', '2026-12-22')).toBe('tomorrow');
    expect(neededByText('2026-12-21', '2026-12-22')).toBe('yesterday');
    expect(neededByText('2026-12-30', '2026-12-22')).toMatch(/30 Dec/);
  });

  it('says how long ago something was posted', () => {
    const now = new Date('2026-12-22T12:00:00Z');
    expect(timeAgo('2026-12-22T11:59:40Z', now)).toBe('just now');
    expect(timeAgo('2026-12-22T11:40:00Z', now)).toBe('20 minutes ago');
    expect(timeAgo('2026-12-22T09:00:00Z', now)).toBe('3 hours ago');
    expect(timeAgo('2026-12-20T09:00:00Z', now)).toBe('2 days ago');
  });

  it('writes a message to pass on that holds the public facts only', () => {
    const text = shareText(appeal());
    expect(text).toBe('AB- blood needed: 3 bags at City General Hospital, Lahore. Can you donate, or pass this on?');
  });
});
