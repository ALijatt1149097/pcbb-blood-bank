// Tests for the blood stock and hospital request screens, drawn the way each
// role meets them. A stand-in answers for the API, so these check what the
// screens show and send, not the rules themselves. The rules are tested
// where they live: app/api/src/stock.test.ts and requests.test.ts.
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RequestDetail, StockSummary, UnitDetail, UnitSummary, User } from '../api';
import { App } from '../App';
import { AuthProvider } from '../auth';
import { unitState } from '../components/supply';
import { bags, daysLeftText, today } from '../lib/format';

// ------------------------------------------------------------- Made-up data

const person = (role: User['role'], fullName: string, hospital: string | null = null): User => ({
  id: `user-${role}`, email: `${role.toLowerCase()}@example.com`, fullName, role, hospital, nadraVerified: false,
});
const bank = person('BANK_STAFF', 'Bilal Bank');
const lab = person('LAB_TECH', 'Lubna Lab');
const ward = person('HOSPITAL_STAFF', 'Hina Ward', 'City General Hospital');
const auditor = person('AUDITOR', 'Asad Auditor');
const donor = person('DONOR', 'Sara Malik');

const stock: StockSummary = {
  today: '2026-12-22',
  rules: { shelfLifeDays: 35, expiryWarningDays: 7, lowStockUnits: 5 },
  groups: [
    { bloodGroup: 'A+', available: 22, expiringSoon: 7, level: 'OK' },
    { bloodGroup: 'A-', available: 2, expiringSoon: 0, level: 'LOW' },
    { bloodGroup: 'B+', available: 25, expiringSoon: 8, level: 'OK' },
    { bloodGroup: 'B-', available: 0, expiringSoon: 0, level: 'OUT' },
    { bloodGroup: 'AB+', available: 9, expiringSoon: 2, level: 'OK' },
    { bloodGroup: 'AB-', available: 2, expiringSoon: 0, level: 'LOW' },
    { bloodGroup: 'O+', available: 29, expiringSoon: 8, level: 'OK' },
    { bloodGroup: 'O-', available: 7, expiringSoon: 1, level: 'OK' },
  ],
  totals: { available: 96, expiringSoon: 26, awaitingTests: 6, expired: 4, reserved: 2 },
};
/** What a hospital is sent: the numbers per group and nothing about single bags. */
const stockForHospital: StockSummary = { ...stock, totals: undefined, groups: stock.groups.map(({ bloodGroup, available, level }) => ({ bloodGroup, available, level })) };

const bag = (over: Partial<UnitSummary> = {}): UnitSummary => ({
  id: 'bag-1', bagNumber: 'PCBB-2026-000594', bloodGroup: 'A+', collectedOn: '2026-11-18', expiresOn: '2026-12-23',
  daysLeft: 1, expired: false, status: 'AVAILABLE', discardReason: null, request: null, ...over,
});
const bagPage = (over: Partial<UnitDetail> = {}): UnitDetail => ({
  ...bag(), donor: { id: 'donor-1', fullName: 'Noman Farooq' }, screening: null,
  discardNote: null, discardedAt: null, discardedBy: null, issuedAt: null, ...over,
});

const nothingAllowed = { approve: false, reject: false, release: false, dispatch: false, cancel: false, deliver: false };
const request = (over: Partial<RequestDetail> = {}): RequestDetail => ({
  id: 'req-1', number: 'REQ-2026-000007', hospital: 'City General Hospital', hospitalCity: 'Lahore', patientRef: 'MR-2026-00478',
  bloodGroup: 'AB-', unitsRequested: 3, unitsApproved: null, urgency: 'EMERGENCY', reason: 'TRAUMA', neededBy: '2026-12-22',
  status: 'PENDING', createdAt: '2026-12-22T03:42:00.000Z', ward: 'Emergency room', notes: null, decisionNote: null,
  requestedBy: 'Hina Ward',
  events: [{ kind: 'SUBMITTED', at: '2026-12-22T03:42:00.000Z', by: 'Hina Ward', byRole: 'HOSPITAL_STAFF', note: null }],
  units: [], can: nothingAllowed, stock: null, ...over,
});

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
  return { calls, sent: (line: string) => calls.filter((call) => call.line === line).map((call) => call.body) };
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

afterEach(() => vi.unstubAllGlobals());

// ------------------------------------------------------------------ The menu

describe('who gets which screens', () => {
  const dashboardAnswers = {
    'GET /stock/summary': stock,
    'GET /requests/summary': { pending: 3, emergencies: 1, approved: 1, dispatched: 1 },
    'GET /donors/stats': { total: 320, byBloodGroup: { 'A+': 80 }, notKnown: 0 },
  };

  it('gives the blood bank both Stock and Requests', async () => {
    open('/dashboard', bank, dashboardAnswers);
    await screen.findByRole('heading', { level: 1 });
    expect(menuNames()).toEqual(expect.arrayContaining(['Stock', 'Requests']));
  });

  it('gives the lab Stock but not Requests, and sends it away from a request address', async () => {
    open('/requests/req-1', lab, dashboardAnswers);
    // Back on the dashboard, because requests are not the lab's business.
    await waitFor(() => expect(menuNames()).toContain('Stock'));
    expect(menuNames()).not.toContain('Requests');
    expect(screen.queryByText('MR-2026-00478')).not.toBeInTheDocument();
  });

  it('gives a hospital Requests but not Stock, and sends it away from a bag address', async () => {
    const { calls } = open('/stock/bag-1', ward, { ...dashboardAnswers, 'GET /stock/summary': stockForHospital });
    await waitFor(() => expect(menuNames()).toContain('Requests'));
    expect(menuNames()).not.toContain('Stock');
    expect(calls.map((call) => call.line)).not.toContain('GET /stock/units/bag-1');
  });

  it('gives a donor neither', async () => {
    open('/stock', donor, { 'GET /account': { donor: null } });
    await screen.findByRole('heading', { level: 1 });
    expect(menuNames()).not.toContain('Stock');
    expect(menuNames()).not.toContain('Requests');
  });
});

// --------------------------------------------------------------------- Stock

describe('blood stock screen', () => {
  const answers = {
    'GET /stock/summary': stock,
    'GET /stock/units?view=available&page=1': { total: 2, page: 1, pageSize: 20, items: [bag(), bag({ id: 'bag-2', bagNumber: 'PCBB-2026-000609', daysLeft: 9, expiresOn: '2026-12-31' })] },
    'GET /stock/units?view=expired&page=1': { total: 1, page: 1, pageSize: 20, items: [bag({ id: 'bag-9', bagNumber: 'PCBB-2026-000590', daysLeft: -2, expired: true })] },
  };

  it('shows every group with its number, and marks the low and the empty ones in words', async () => {
    open('/stock', bank, answers);
    const grid = within(await screen.findByRole('region', { name: /Usable bags by blood group/ }));
    expect(grid.getAllByRole('listitem')).toHaveLength(8);
    expect(grid.getAllByText('Running low')).toHaveLength(2);
    expect(grid.getByText('None in stock')).toBeInTheDocument();
  });

  it('warns about expired bags still on the shelf, with a way to see them', async () => {
    open('/stock', bank, answers);
    expect(await screen.findByText(/past the expiry date/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show them' }));
    expect(await screen.findByRole('link', { name: 'PCBB-2026-000590' })).toHaveAttribute('href', '/stock/bag-9');
    expect(screen.getByText('Expired 2 days ago')).toBeInTheDocument();
  });

  it('lists bags with the one to use first on top, each leading to its own page', async () => {
    open('/stock', bank, answers);
    const rows = within(await screen.findByRole('table')).getAllByRole('row').slice(1);
    expect(within(rows[0]).getByRole('link')).toHaveAttribute('href', '/stock/bag-1');
    expect(rows[0]).toHaveTextContent('1 day left');
    expect(rows[1]).toHaveTextContent('9 days left');
  });

  it('has no faults that axe can find', async () => {
    const { container } = open('/stock', bank, answers);
    await screen.findByRole('table');
    expect(await faults(container)).toEqual([]);
  });
});

// ------------------------------------------------------------------- One bag

describe('bag page for the lab', () => {
  const waiting = bagPage({ status: 'QUARANTINE', daysLeft: 33 });
  const clear = { HIV: 'NON_REACTIVE', HBV: 'NON_REACTIVE', HCV: 'NON_REACTIVE', SYPHILIS: 'NON_REACTIVE', MALARIA: 'NON_REACTIVE' };

  it('starts with no result chosen, and will not save until all five are', async () => {
    const { sent } = open('/stock/bag-1', lab, { 'GET /stock/units/bag-1': waiting });
    await screen.findByRole('heading', { name: 'Screening tests' });
    expect(screen.getAllByRole('radio')).toHaveLength(10);
    for (const radio of screen.getAllByRole('radio')) expect(radio).not.toBeChecked();

    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'HIV' })).getByLabelText('Clear'));
    await userEvent.click(screen.getByRole('button', { name: 'Save results' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Still to do: Hepatitis B, Hepatitis C, Syphilis, Malaria');
    expect(sent('POST /stock/units/bag-1/test')).toEqual([]);
  });

  it('sends the five results and says the bag is now in stock', async () => {
    const saved = bagPage({ status: 'AVAILABLE', screening: { outcome: 'CLEAR', testedAt: '2026-12-22T07:00:00.000Z', testedBy: 'Lubna Lab', results: clear as never } });
    const { sent } = open('/stock/bag-1', lab, { 'GET /stock/units/bag-1': waiting, 'POST /stock/units/bag-1/test': saved });
    await screen.findByRole('heading', { name: 'Screening tests' });
    for (const group of screen.getAllByRole('radiogroup')) await userEvent.click(within(group).getByLabelText('Clear'));
    await userEvent.click(screen.getByRole('button', { name: 'Save results' }));

    expect(await screen.findByText('Results saved. The bag is now in stock.')).toBeInTheDocument();
    expect(sent('POST /stock/units/bag-1/test')).toEqual([{ bloodGroup: 'A+', results: clear, confirmGroupChange: false }]);
    expect(screen.getByText('All five screening tests were clear.')).toBeInTheDocument();
  });

  it('says before saving that a reactive result removes the bag', async () => {
    open('/stock/bag-1', lab, { 'GET /stock/units/bag-1': waiting });
    await screen.findByRole('heading', { name: 'Screening tests' });
    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Hepatitis C' })).getByLabelText('Reactive'));
    expect(screen.getByRole('alert')).toHaveTextContent('Hepatitis C marked reactive. Saving will remove this bag.');
    expect(screen.getByRole('button', { name: 'Save results and remove the bag' })).toBeInTheDocument();
  });

  it('asks for a tick before changing the blood group on record', async () => {
    const { sent } = open('/stock/bag-1', lab, { 'GET /stock/units/bag-1': waiting, 'POST /stock/units/bag-1/test': bagPage({ bloodGroup: 'O+' }) });
    await screen.findByRole('heading', { name: 'Screening tests' });
    for (const group of screen.getAllByRole('radiogroup')) await userEvent.click(within(group).getByLabelText('Clear'));
    await userEvent.selectOptions(screen.getByLabelText('Blood group found by the lab'), 'O+');
    await userEvent.click(screen.getByRole('button', { name: 'Save results' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Tick the box to confirm the change of blood group');
    expect(sent('POST /stock/units/bag-1/test')).toEqual([]);

    await userEvent.click(screen.getByLabelText(/I have checked the sample again/));
    await userEvent.click(screen.getByRole('button', { name: 'Save results' }));
    await waitFor(() => expect(sent('POST /stock/units/bag-1/test')).toHaveLength(1));
    expect(sent('POST /stock/units/bag-1/test')[0]).toMatchObject({ bloodGroup: 'O+', confirmGroupChange: true });
  });

  it('has no faults that axe can find', async () => {
    const { container } = open('/stock/bag-1', lab, { 'GET /stock/units/bag-1': waiting });
    await screen.findByRole('heading', { name: 'Screening tests' });
    expect(await faults(container)).toEqual([]);
  });
});

describe('bag page for the blood bank', () => {
  it('has no lab form, only word that the lab is still to test', async () => {
    open('/stock/bag-1', bank, { 'GET /stock/units/bag-1': bagPage({ status: 'QUARANTINE' }) });
    expect(await screen.findByText(/Waiting for the lab/)).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });

  it('is told that a bag failed, but not which test', async () => {
    const failed = bagPage({
      status: 'DISCARDED', discardReason: 'FAILED_SCREENING', discardedAt: '2026-12-22T07:00:00.000Z', discardedBy: 'Lubna Lab',
      screening: { outcome: 'REACTIVE', testedAt: '2026-12-22T07:00:00.000Z', testedBy: 'Lubna Lab', results: null },
    });
    open('/stock/bag-1', bank, { 'GET /stock/units/bag-1': failed });
    expect(await screen.findByText(/Which test reacted is shown to the lab and the administrator only/)).toBeInTheDocument();
    expect(screen.queryByText('Reactive')).not.toBeInTheDocument();
  });

  it('asks twice before removing a bag, because that cannot be undone', async () => {
    const removed = bagPage({ status: 'DISCARDED', discardReason: 'DAMAGED', discardedAt: '2026-12-22T07:00:00.000Z', discardedBy: 'Bilal Bank' });
    const { sent } = open('/stock/bag-1', bank, { 'GET /stock/units/bag-1': bagPage(), 'POST /stock/units/bag-1/discard': removed });
    await userEvent.selectOptions(await screen.findByLabelText('Why is it being removed?'), 'DAMAGED');
    await userEvent.click(screen.getByRole('button', { name: 'Remove from stock' }));
    expect(screen.getByText('Remove bag PCBB-2026-000594 from stock?')).toBeInTheDocument();
    expect(sent('POST /stock/units/bag-1/discard')).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Yes, remove it' }));
    expect(await screen.findByText('The bag was removed from stock.')).toBeInTheDocument();
    expect(sent('POST /stock/units/bag-1/discard')).toEqual([{ reason: 'DAMAGED' }]);
  });

  it('offers an auditor nothing to change', async () => {
    open('/stock/bag-1', auditor, { 'GET /stock/units/bag-1': bagPage() });
    await screen.findByRole('heading', { name: 'Screening tests' });
    expect(screen.queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });
});

// ------------------------------------------------------------ Asking for blood

describe('request form for a hospital', () => {
  const answers = { 'GET /stock/summary': stockForHospital };

  async function fill() {
    await userEvent.type(await screen.findByLabelText("Patient's hospital number"), 'mr-2026-00123');
    await userEvent.selectOptions(screen.getByLabelText("Patient's blood group"), 'O+');
    await userEvent.clear(screen.getByLabelText('Number of bags'));
    await userEvent.type(screen.getByLabelText('Number of bags'), '2');
    await userEvent.click(screen.getByRole('radio', { name: /Urgent/ }));
    await userEvent.selectOptions(screen.getByLabelText('What is the blood needed for?'), 'SURGERY');
  }

  it('shows what the blood bank has, without bag numbers', async () => {
    open('/requests/new', ward, answers);
    await screen.findByRole('heading', { name: 'In stock at the blood bank' });
    expect(await screen.findByText('22 bags')).toBeInTheDocument();
    expect(screen.getAllByText('Running low')).toHaveLength(2);
    expect(screen.queryByText(/PCBB-2026-/)).not.toBeInTheDocument();
  });

  it('names each missing answer next to its box and puts the keyboard on the first', async () => {
    const { sent } = open('/requests/new', ward, answers);
    await userEvent.click(await screen.findByRole('button', { name: 'Send request' }));
    const number = screen.getByLabelText("Patient's hospital number");
    expect(number).toHaveAttribute('aria-invalid', 'true');
    expect(number).toHaveAccessibleDescription(/3 to 30 letters, digits, dashes or slashes/);
    expect(number).toHaveFocus();
    expect(screen.getByLabelText("Patient's blood group")).toHaveAccessibleDescription(/Choose the patient's blood group/);
    expect(screen.getByLabelText('What is the blood needed for?')).toHaveAccessibleDescription(/Choose what the blood is needed for/);
    expect(sent('POST /requests')).toEqual([]);
  });

  it('refuses more than 10 bags before anything is sent', async () => {
    const { sent } = open('/requests/new', ward, answers);
    await fill();
    await userEvent.clear(screen.getByLabelText('Number of bags'));
    await userEvent.type(screen.getByLabelText('Number of bags'), '11');
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(screen.getByLabelText('Number of bags')).toHaveAccessibleDescription(/whole number from 1 to 10/);
    expect(sent('POST /requests')).toEqual([]);
  });

  it('sends the request without naming a hospital, then opens it', async () => {
    const created = request({ id: 'req-9', number: 'REQ-2026-000010', patientRef: 'MR-2026-00123', bloodGroup: 'O+', unitsRequested: 2, urgency: 'URGENT' });
    const { sent } = open('/requests/new', ward, { ...answers, 'POST /requests': created, 'GET /requests/req-9': created });
    await fill();
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));

    expect(await screen.findByRole('heading', { name: 'Request REQ-2026-000010' })).toBeInTheDocument();
    expect(screen.getByText('Request sent. The blood bank has it now.')).toBeInTheDocument();
    const [body] = sent('POST /requests');
    expect(body).toMatchObject({ patientRef: 'mr-2026-00123', bloodGroup: 'O+', unitsRequested: 2, urgency: 'URGENT', reason: 'SURGERY', neededBy: today() });
    // Which hospital it is for comes from the signed-in account on the server, never from the form.
    expect(Object.keys(body)).not.toContain('hospitalId');
    expect(Object.keys(body)).not.toContain('hospital');
  });

  it('points to the open request when the patient already has one', async () => {
    open('/requests/new', ward, {
      ...answers,
      'POST /requests': { status: 409, body: { error: 'This patient already has an open request (REQ-2026-000004)', requestId: 'req-4' } },
    });
    await fill();
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This patient already has an open request');
    expect(screen.getByRole('link', { name: 'Open that request' })).toHaveAttribute('href', '/requests/req-4');
  });

  it('has no faults that axe can find, also with the mistakes showing', async () => {
    const { container } = open('/requests/new', ward, answers);
    await userEvent.click(await screen.findByRole('button', { name: 'Send request' }));
    expect(await faults(container)).toEqual([]);
  });
});

// --------------------------------------------------------------- One request

describe('request page', () => {
  const shortOfStock = { sameGroup: 2, compatible: 11, compatibleGroups: [{ bloodGroup: 'A-', available: 2 }, { bloodGroup: 'B-', available: 2 }, { bloodGroup: 'O-', available: 7 }] };
  const waiting = request({ can: { ...nothingAllowed, approve: true, reject: true }, stock: shortOfStock });
  const reserved = [
    { id: 'bag-1', bagNumber: 'PCBB-2026-000601', bloodGroup: 'AB-', expiresOn: '2027-01-02', status: 'RESERVED' as const },
    { id: 'bag-2', bagNumber: 'PCBB-2026-000640', bloodGroup: 'A-', expiresOn: '2027-01-09', status: 'RESERVED' as const },
  ];

  it('shows only the steps the server allows this person', async () => {
    open('/requests/req-1', ward, { 'GET /requests/req-1': request({ can: { ...nothingAllowed, cancel: true } }) });
    expect(await screen.findByRole('button', { name: 'Cancel this request' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve and reserve the bags' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm delivery' })).not.toBeInTheDocument();
  });

  it('tells the blood bank about a shortage before it decides', async () => {
    open('/requests/req-1', bank, { 'GET /requests/req-1': waiting });
    expect(await screen.findByText(/2 bags of AB-/)).toBeInTheDocument();
    expect(screen.getByLabelText('Bags to send')).toHaveValue(3);
    expect(screen.getByText('Only 2 bags can be sent unless other safe groups are used.')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText(/Use other safe groups if AB- runs short/));
    expect(screen.queryByText(/Only 2 bags can be sent/)).not.toBeInTheDocument();
  });

  it('sends the decision and then lists the reserved bags', async () => {
    const approved = request({
      status: 'APPROVED', unitsApproved: 2, units: reserved, can: { ...nothingAllowed, release: true, dispatch: true },
      events: [...waiting.events, { kind: 'APPROVED', at: '2026-12-22T04:12:00.000Z', by: 'Bilal Bank', byRole: 'BANK_STAFF', note: '2 of 3 bags' }],
    });
    const { sent } = open('/requests/req-1', bank, { 'GET /requests/req-1': waiting, 'POST /requests/req-1/approve': approved });
    await userEvent.clear(await screen.findByLabelText('Bags to send'));
    await userEvent.type(screen.getByLabelText('Bags to send'), '2');
    await userEvent.click(screen.getByLabelText(/Use other safe groups/));
    await userEvent.click(screen.getByRole('button', { name: 'Approve and reserve the bags' }));

    expect(await screen.findByText('Approved. 2 bags reserved for this request.')).toBeInTheDocument();
    expect(sent('POST /requests/req-1/approve')).toEqual([{ units: 2, allowCompatible: true, note: null }]);
    expect(screen.getByRole('link', { name: 'PCBB-2026-000601' })).toHaveAttribute('href', '/stock/bag-1');
    expect(screen.getByText(/1 bag is of another group that is safe for a AB- patient/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record 2 bags as sent' })).toBeInTheDocument();
  });

  it('shows the server’s refusal when stock ran out meanwhile, and keeps the form', async () => {
    open('/requests/req-1', bank, {
      'GET /requests/req-1': waiting,
      'POST /requests/req-1/approve': { status: 409, body: { error: 'Only 2 bags of AB- are in stock. Approve that many, or fewer' } },
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Approve and reserve the bags' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Only 2 bags of AB- are in stock');
    expect(screen.getByLabelText('Bags to send')).toBeInTheDocument();
  });

  it('wants a reason before a request is turned down', async () => {
    const { sent } = open('/requests/req-1', bank, { 'GET /requests/req-1': waiting, 'POST /requests/req-1/reject': request({ status: 'REJECTED', decisionNote: 'Please send a fresh sample first' }) });
    await userEvent.click(await screen.findByRole('button', { name: 'Do not approve…' }));
    await userEvent.click(screen.getByRole('button', { name: 'Do not approve this request' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Give a short reason');
    expect(sent('POST /requests/req-1/reject')).toEqual([]);

    await userEvent.type(screen.getByLabelText('Why is the request not approved?'), 'Please send a fresh sample first');
    await userEvent.click(screen.getByRole('button', { name: 'Do not approve this request' }));
    expect(await screen.findByText(/The blood bank did not approve this request/)).toBeInTheDocument();
    expect(sent('POST /requests/req-1/reject')).toEqual([{ reason: 'Please send a fresh sample first' }]);
  });

  it('gives a hospital its bag numbers as plain text, with no way into the stock screens', async () => {
    const onItsWay = request({
      status: 'DISPATCHED', unitsApproved: 2, can: { ...nothingAllowed, deliver: true },
      units: reserved.map((unit) => ({ ...unit, id: null, status: 'ISSUED' as const })),
    });
    const { sent } = open('/requests/req-1', ward, { 'GET /requests/req-1': onItsWay, 'POST /requests/req-1/deliver': request({ status: 'DELIVERED', unitsApproved: 2 }) });
    expect(await screen.findByText('PCBB-2026-000601')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'PCBB-2026-000601' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Confirm delivery' }));
    expect(await screen.findByText('Delivery confirmed. This request is complete.')).toBeInTheDocument();
    expect(sent('POST /requests/req-1/deliver')).toEqual([{ note: null }]);
  });

  it('asks before cancelling', async () => {
    const { sent } = open('/requests/req-1', ward, {
      'GET /requests/req-1': request({ can: { ...nothingAllowed, cancel: true } }),
      'POST /requests/req-1/cancel': request({ status: 'CANCELLED' }),
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel this request' }));
    expect(screen.getByText('Cancel request REQ-2026-000007? This cannot be undone.')).toBeInTheDocument();
    expect(sent('POST /requests/req-1/cancel')).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Yes, cancel this request' }));
    expect(await screen.findByText('The request was cancelled.')).toBeInTheDocument();
  });

  it('marks where the request is on its way from asked to delivered', async () => {
    const events: RequestDetail['events'] = [
      { kind: 'SUBMITTED', at: '2026-12-22T03:42:00.000Z', by: 'Hina Ward', byRole: 'HOSPITAL_STAFF', note: null },
      { kind: 'APPROVED', at: '2026-12-22T04:12:00.000Z', by: 'Bilal Bank', byRole: 'BANK_STAFF', note: null },
      { kind: 'DISPATCHED', at: '2026-12-22T06:00:00.000Z', by: 'Bilal Bank', byRole: 'BANK_STAFF', note: null },
    ];
    open('/requests/req-1', ward, { 'GET /requests/req-1': request({ status: 'DISPATCHED', events }) });
    const steps = within(await screen.findByRole('list', { name: 'Progress of this request' })).getAllByRole('listitem');
    expect(steps.map((step) => step.textContent)).toEqual([
      expect.stringContaining('Asked'), expect.stringContaining('Approved'), expect.stringContaining('On its way'), expect.stringContaining('Delivered'),
    ]);
    // Three steps are done, and the fourth is the one being waited for.
    expect(steps.slice(0, 3).every((step) => step.textContent?.includes('(done)'))).toBe(true);
    expect(steps[3]).toHaveAttribute('aria-current', 'step');
    expect(steps[3]).toHaveTextContent('Waiting for the hospital to confirm it arrived');
  });

  it('says "not found" for a request the server will not show, such as another hospital’s', async () => {
    open('/requests/req-2', ward, { 'GET /requests/req-2': { status: 404, body: { error: 'Request not found' } } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Request not found');
    expect(screen.getByRole('link', { name: 'Back to blood requests' })).toHaveAttribute('href', '/requests');
  });

  it('has no faults that axe can find, for the blood bank and for the hospital', async () => {
    const first = open('/requests/req-1', bank, { 'GET /requests/req-1': waiting });
    await screen.findByLabelText('Bags to send');
    expect(await faults(first.container)).toEqual([]);
    first.unmount();

    const second = open('/requests/req-1', ward, { 'GET /requests/req-1': request({ status: 'DISPATCHED', can: { ...nothingAllowed, deliver: true }, units: reserved.map((u) => ({ ...u, id: null })) }) });
    await screen.findByRole('button', { name: 'Confirm delivery' });
    expect(await faults(second.container)).toEqual([]);
  });
});

// -------------------------------------------------------------- Request list

describe('request list', () => {
  const row = request();
  const answers = {
    'GET /requests?view=open&page=1': { total: 1, page: 1, pageSize: 20, items: [row] },
    'GET /requests/summary': { pending: 1, emergencies: 1, approved: 0, dispatched: 0 },
  };

  it('offers a hospital the button to ask for blood, and leaves out the hospital column', async () => {
    open('/requests', ward, answers);
    expect(await screen.findByRole('link', { name: 'REQ-2026-000007' })).toHaveAttribute('href', '/requests/req-1');
    expect(screen.getByRole('link', { name: 'Request blood' })).toHaveAttribute('href', '/requests/new');
    expect(screen.queryByRole('columnheader', { name: 'Hospital' })).not.toBeInTheDocument();
  });

  it('shows the blood bank which hospital asks, and no button to ask', async () => {
    open('/requests', bank, answers);
    await screen.findByRole('link', { name: 'REQ-2026-000007' });
    expect(screen.getByRole('columnheader', { name: 'Hospital' })).toBeInTheDocument();
    expect(screen.getByText('City General Hospital')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Request blood' })).not.toBeInTheDocument();
  });

  it('says urgency and status in words, not by colour alone', async () => {
    open('/requests', bank, answers);
    const line = (await screen.findByRole('link', { name: 'REQ-2026-000007' })).closest('tr')!;
    expect(line).toHaveTextContent('Emergency');
    expect(line).toHaveTextContent('Waiting for the blood bank');
  });

  it('has no faults that axe can find', async () => {
    const { container } = open('/requests', bank, answers);
    await screen.findByRole('link', { name: 'REQ-2026-000007' });
    expect(await faults(container)).toEqual([]);
  });
});

// ------------------------------------------------------------- Small helpers

describe('words for bags and dates', () => {
  it('counts bags in words', () => {
    expect(bags(0)).toBe('0 bags');
    expect(bags(1)).toBe('1 bag');
    expect(bags(12)).toBe('12 bags');
  });

  it('says how long a bag has left', () => {
    expect(daysLeftText(9)).toBe('9 days left');
    expect(daysLeftText(1)).toBe('1 day left');
    expect(daysLeftText(0)).toBe('Last day today');
    expect(daysLeftText(-1)).toBe('Expired 1 day ago');
    expect(daysLeftText(-3)).toBe('Expired 3 days ago');
  });

  it('calls a tested bag past its date "Expired", whatever its status still says', () => {
    expect(unitState(bag()).label).toBe('In stock');
    expect(unitState(bag({ expired: true, daysLeft: -1 })).label).toBe('Expired');
    expect(unitState(bag({ status: 'QUARANTINE' })).label).toBe('Waiting for tests');
    expect(unitState(bag({ status: 'DISCARDED', expired: true })).label).toBe('Removed');
  });
});
