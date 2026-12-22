// Tests for the emergency alert, family circle and thalassaemia screens,
// drawn the way each role meets them. A stand-in answers for the API, so
// these check what the screens show and send. The rules themselves (who is
// matched, who may see what) are tested where they live:
// app/api/src/alerts.test.ts, family.test.ts and carePlans.test.ts.
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RequestDetail, User } from '../api';
import { App } from '../App';
import { AuthProvider } from '../auth';
import { donorsNeeded } from '../components/carePlanForm';
import { addDays } from '../lib/eligibility';
import { today } from '../lib/format';
import {
  everyText, type AlertDetail, type AlertPreview, type AlertSummary, type Candidates, type CarePlanDetail, type FamilyCircle, type FamilyMatch,
  type OwnAlert, type OwnAlerts, type OwnProgramme,
} from '../lib/matching';

// ------------------------------------------------------------- Made-up data

const person = (role: User['role'], fullName: string, hospital: string | null = null): User => ({
  id: `user-${role}`, email: `${role.toLowerCase()}@example.com`, fullName, role, hospital, nadraVerified: false,
});
const bank = person('BANK_STAFF', 'Bilal Bank');
const lab = person('LAB_TECH', 'Lubna Lab');
const ward = person('HOSPITAL_STAFF', 'Hina Ward', 'City General Hospital');
const auditor = person('AUDITOR', 'Asad Auditor');
const donor = person('DONOR', 'Sara Malik');

const counts = { alerted: 14, coming: 3, declined: 2, waiting: 9, donated: 1 };
const alertLine = (over: Partial<AlertSummary> = {}): AlertSummary => ({
  id: 'alert-1', number: 'ALT-2026-000003', bloodGroup: 'AB-', unitsNeeded: 3, urgency: 'EMERGENCY', city: 'Lahore',
  place: 'City General Hospital', sentAt: '2026-12-22T03:43:00.000Z', expiresAt: '2026-12-22T15:43:00.000Z', open: true,
  endedBecause: null, automatic: true, sentBy: null, request: { id: 'req-1', number: 'REQ-2026-000007', hospital: 'City General Hospital' },
  counts, ...over,
});
const MESSAGE = 'PCBB: AB- blood is needed now at City General Hospital, Lahore. Your blood group can help. Sign in to answer.';
const alertPage = (over: Partial<AlertDetail> = {}): AlertDetail => ({
  ...alertLine(),
  message: MESSAGE,
  deliveries: [
    { id: 'del-1', donorId: 'donor-1', fullName: 'Noman Farooq', bloodGroup: 'AB-', city: 'Lahore', hasAccount: true, seen: true, response: 'COMING', respondedAt: '2026-12-22T03:50:00.000Z', byStaff: false, donated: false },
    { id: 'del-2', donorId: 'donor-2', fullName: 'Ayesha Khan', bloodGroup: 'O-', city: 'Lahore', hasAccount: false, seen: false, response: 'NONE', respondedAt: null, byStaff: false, donated: false },
  ],
  ...over,
});
const ownAlert = (over: Partial<OwnAlert> = {}): OwnAlert => ({
  id: 'del-9', bloodGroup: 'AB-', urgency: 'EMERGENCY', place: 'City General Hospital', city: 'Lahore', message: MESSAGE,
  sentAt: '2026-12-22T03:43:00.000Z', expiresAt: '2026-12-22T15:43:00.000Z', open: true, endedBecause: null, response: 'NONE',
  respondedAt: null, byStaff: false, donated: false, ...over,
});
const ownAlerts = (over: Partial<OwnAlerts> = {}): OwnAlerts => ({ hasDonorRecord: true, emergencyAlerts: true, open: [ownAlert()], past: [], ...over });
const preview: AlertPreview = {
  need: { bloodGroup: 'AB-', city: 'Lahore', place: 'City General Hospital', urgency: 'EMERGENCY', unitsNeeded: 3, requestId: 'req-1' },
  donors: 14, withAccount: 1,
  byGroup: [{ bloodGroup: 'AB-', donors: 2 }, { bloodGroup: 'O-', donors: 12 }],
  cities: [{ city: 'Lahore', km: 0, donors: 14 }],
  resting: 2, overLimit: 0, message: MESSAGE, openHours: 12,
  rules: { nearbyKm: 50, maxDonors: 40, quietHours: 24 },
  existingAlert: null,
};

const nothingAllowed = { approve: false, reject: false, release: false, dispatch: false, cancel: false, deliver: false };
const request = (over: Partial<RequestDetail> = {}): RequestDetail => ({
  id: 'req-1', number: 'REQ-2026-000007', hospital: 'City General Hospital', hospitalCity: 'Lahore', patientRef: 'MR-2026-00478',
  bloodGroup: 'AB-', unitsRequested: 3, unitsApproved: null, urgency: 'EMERGENCY', reason: 'TRAUMA', neededBy: '2026-12-22',
  status: 'PENDING', createdAt: '2026-12-22T03:42:00.000Z', ward: 'Emergency room', notes: null, decisionNote: null,
  requestedBy: 'Hina Ward',
  events: [{ kind: 'SUBMITTED', at: '2026-12-22T03:42:00.000Z', by: 'Hina Ward', byRole: 'HOSPITAL_STAFF', note: null }],
  units: [], can: nothingAllowed, stock: null, ...over,
});

const circle = (over: Partial<FamilyCircle> = {}): FamilyCircle => ({
  me: { bloodGroup: 'O+', city: 'Lahore', eligibility: { eligible: true, reason: 'May donate today' } },
  members: [
    { id: 'fam-1', name: 'Ammi', relation: 'PARENT', bloodGroup: 'A+', city: 'Lahore' },
    { id: 'fam-2', name: 'Bilal', relation: 'SIBLING', bloodGroup: null, city: null },
  ],
  limit: 12,
  relations: ['PARENT', 'SPOUSE', 'CHILD', 'SIBLING', 'GRANDPARENT', 'RELATIVE', 'FRIEND'],
  cities: ['Islamabad', 'Karachi', 'Lahore'],
  ...over,
});
const match: FamilyMatch = {
  member: circle().members[0]!,
  groups: ['A+', 'A-', 'O+', 'O-'],
  circle: [{ id: 'self', name: 'You', relation: 'SELF', bloodGroup: 'O+', ableToGiveNow: true, note: null }],
  unknownGroups: 1,
  bank: [
    { bloodGroup: 'A+', level: 'OK' }, { bloodGroup: 'A-', level: 'LOW' }, { bloodGroup: 'O+', level: 'OK' }, { bloodGroup: 'O-', level: 'OUT' },
  ],
  donorsNearby: { city: 'Lahore', nearby: [], band: 'FEW', atLeast: 0 },
};

const plan = (over: Partial<CarePlanDetail> = {}): CarePlanDetail => ({
  id: 'plan-1', number: 'PLAN-2026-000004', hospital: 'City General Hospital', hospitalCity: 'Lahore', patientRef: 'MR-2019-00311',
  bloodGroup: 'B+', unitsPerVisit: 1, intervalDays: 28, nextVisitOn: '2026-12-29', lastVisitOn: '2026-12-01', visitsDone: 4,
  status: 'ACTIVE', overdue: false, panel: { needed: 4, active: 2, invited: 1, short: 2 }, nextVisitState: 'COVERED',
  createdAt: '2026-08-01T05:00:00.000Z', notes: 'Day care ward', createdBy: 'Hina Ward',
  schedule: [
    { date: '2026-12-29', state: 'COVERED', missing: 0, donors: 1, turns: [{ donorId: 'donor-1', fullName: 'Noman Farooq', giveFrom: '2026-12-22', giveTo: '2026-12-27' }] },
    { date: '2027-01-26', state: 'SHORT', missing: 1, donors: 0, turns: [] },
  ],
  members: [
    { id: 'mem-1', donorId: 'donor-1', fullName: 'Noman Farooq', bloodGroup: 'B+', sameGroup: true, city: 'Lahore', hasAccount: true, status: 'ACTIVE', invitedAt: '2026-08-02T05:00:00.000Z', respondedAt: '2026-08-03T05:00:00.000Z', byStaff: false, nextEligibleOn: null },
    { id: 'mem-2', donorId: 'donor-2', fullName: 'Ayesha Khan', bloodGroup: 'O+', sameGroup: false, city: 'Lahore', hasAccount: false, status: 'INVITED', invitedAt: '2026-12-20T05:00:00.000Z', respondedAt: null, byStaff: false, nextEligibleOn: null },
  ],
  can: { edit: false, recordVisit: false, pause: false, resume: false, end: false, invite: true },
  ...over,
});
/** The same plan as its hospital is sent it: no donor is named anywhere. */
const planForHospital = (over: Partial<CarePlanDetail> = {}): CarePlanDetail =>
  plan({
    members: null,
    schedule: plan().schedule.map((visit) => ({ ...visit, turns: null })),
    can: { edit: true, recordVisit: true, pause: true, resume: false, end: true, invite: false },
    ...over,
  });
const candidates: Candidates = {
  total: 1, stillNeeded: 1,
  items: [{ donorId: 'donor-3', fullName: 'Usman Tariq', bloodGroup: 'B+', sameGroup: true, city: 'Lahore', km: 0, donations: 3, nextEligibleOn: null, hasAccount: true }],
};
const programme = (over: Partial<OwnProgramme> = {}): OwnProgramme => ({
  hasDonorRecord: true, regularDonor: true, bloodGroup: 'B+', memberships: [], rules: { daysBetweenDonations: 84, usualIntervalDays: 28 }, ...over,
});
const invitation = {
  id: 'mem-7', status: 'INVITED' as const, hospital: 'City General Hospital', city: 'Lahore', patientGroup: 'B+', intervalDays: 28,
  paused: false, invitedAt: '2026-12-20T05:00:00.000Z', respondedAt: null, nextTurn: null,
};

// ------------------------------------------------------- A stand-in for the API

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
type Answer = unknown | ((body: Record<string, unknown>) => unknown);

/**
 * Answers the app's calls from a table of "METHOD /path" lines. An answer of
 * the form { status, body } is sent as that error, and null as "done, nothing
 * to say" (204). Every call is kept, so a test can look at what was sent.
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
    if (answer === null) return new Response(null, { status: 204 });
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

describe('The menu', () => {
  it('gives a donor alerts, the family circle and the regular donor programme, with what is waiting', async () => {
    open('/dashboard', donor, { 'GET /alerts/mine/count': { alerts: 2, invitations: 1 } });
    await waitFor(() => expect(menuNames()).toEqual(expect.arrayContaining(['Alerts2 waiting for your answer', 'Family circle'])));
    expect(menu().getByRole('link', { name: /Regular donor/ })).toHaveAttribute('href', '/thalassaemia');
    // The same news at the top of the donor's first screen.
    expect(await screen.findByRole('link', { name: 'See the 2 alerts and answer' })).toHaveAttribute('href', '/alerts');
    expect(screen.getByRole('link', { name: 'Read the invitation' })).toHaveAttribute('href', '/thalassaemia');
  });

  it('gives the blood bank alerts and thalassaemia, and never the family circle', async () => {
    open('/dashboard', bank);
    await waitFor(() => expect(menuNames()).toEqual(expect.arrayContaining(['Alerts', 'Thalassaemia'])));
    expect(menuNames()).not.toContain('Family circle');
  });

  it('gives a hospital thalassaemia only', async () => {
    open('/dashboard', ward);
    await waitFor(() => expect(menuNames()).toContain('Thalassaemia'));
    expect(menuNames()).not.toContain('Alerts');
    expect(menuNames()).not.toContain('Family circle');
  });

  it('gives the lab none of them', async () => {
    open('/dashboard', lab);
    await waitFor(() => expect(menuNames()).toContain('Stock'));
    for (const name of ['Alerts', 'Family circle', 'Thalassaemia', 'Regular donor']) expect(menuNames()).not.toContain(name);
  });

  it('sends people away from screens that are not for their role', async () => {
    const first = open('/family', bank);
    expect(await screen.findByRole('heading', { level: 1, name: /Welcome/ })).toBeInTheDocument();
    expect(first.calls.map((call) => call.line)).not.toContain('GET /family');
    first.unmount();

    const second = open('/alerts', ward);
    expect(await screen.findByRole('heading', { level: 1, name: /Welcome/ })).toBeInTheDocument();
    expect(second.calls.map((call) => call.line)).not.toContain('GET /alerts?view=open&page=1');
    second.unmount();

    open('/alerts/new', donor);
    expect(await screen.findByRole('heading', { level: 1, name: /Welcome/ })).toBeInTheDocument();
  });

  it('shows staff the numbers that need attention on the dashboard', async () => {
    open('/dashboard', bank, {
      'GET /alerts?view=open&pageSize=1': { total: 1, page: 1, pageSize: 1, view: 'open', open: 1, items: [] },
      'GET /care-plans/summary': { active: 4, dueSoon: 2, shortOfDonors: 1 },
    });
    expect(await screen.findByRole('link', { name: /^1\s*Alerts asking donors now$/ })).toHaveAttribute('href', '/alerts');
    expect(screen.getByRole('link', { name: /^1\s*Patients short of regular donors$/ })).toHaveAttribute('href', '/thalassaemia');
  });
});

// ------------------------------------------------------- Alerts, for a donor

describe('A donor and an emergency alert', () => {
  it('says what is needed and where, and nothing about the patient', async () => {
    const { container } = open('/alerts', donor, { 'GET /alerts/mine': ownAlerts() });
    expect(await screen.findByRole('heading', { name: 'AB- blood is needed now' })).toBeInTheDocument();
    expect(screen.getByText('City General Hospital, Lahore')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/MR-\d/);
    expect(await faults(container)).toEqual([]);
  });

  it('takes "I can come" with one press and says what to do next', async () => {
    const { sent } = open('/alerts', donor, {
      'GET /alerts/mine': ownAlerts(),
      'POST /alerts/mine/del-9/respond': (body: Record<string, unknown>) => ownAlert({ response: body.response as 'COMING', respondedAt: '2026-12-22T04:00:00.000Z' }),
    });
    await userEvent.click(await screen.findByRole('button', { name: 'I can come' }));
    expect(await screen.findByText('You said you can come. Thank you.')).toBeInTheDocument();
    expect(sent('POST /alerts/mine/del-9/respond')).toEqual([{ response: 'COMING' }]);
    // A change of mind stays possible while the alert is open.
    expect(screen.getByRole('button', { name: 'I cannot come after all' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'I can come' })).not.toBeInTheDocument();
  });

  it('lets the donor switch alerts off', async () => {
    const { sent } = open('/alerts', donor, {
      'GET /alerts/mine': ownAlerts({ open: [] }),
      'PUT /alerts/preferences': { emergencyAlerts: false },
    });
    const choice = await screen.findByRole('checkbox', { name: /Send me emergency alerts/ });
    expect(choice).toBeChecked();
    await userEvent.click(choice);
    expect(await screen.findByText('Alerts are off. You will not be asked.')).toBeInTheDocument();
    expect(sent('PUT /alerts/preferences')).toEqual([{ emergencyAlerts: false }]);
    expect(choice).not.toBeChecked();
  });

  it('keeps earlier alerts with how they ended', async () => {
    open('/alerts', donor, {
      'GET /alerts/mine': ownAlerts({ open: [], past: [ownAlert({ id: 'del-3', open: false, endedBecause: 'The blood was found', response: 'DECLINED' })] }),
    });
    expect(await screen.findByText('Nobody needs your help right now.', { exact: false })).toBeInTheDocument();
    expect(screen.getByText(/The blood was found/)).toBeInTheDocument();
    expect(screen.getByText('Cannot come')).toBeInTheDocument();
  });
});

// -------------------------------------------------- Alerts, for the blood bank

describe('The blood bank and donor alerts', () => {
  const list = { total: 1, page: 1, pageSize: 20, view: 'open', open: 1, items: [alertLine()] };

  it('lists the alerts with the answers counted', async () => {
    const { container } = open('/alerts', bank, { 'GET /alerts?view=open&page=1': list });
    const row = (await screen.findByRole('link', { name: 'ALT-2026-000003' })).closest('tr')!;
    expect(within(row).getByText('14 donors asked')).toBeInTheDocument();
    expect(within(row).getByText('3 coming, 2 cannot, 9 no answer yet')).toBeInTheDocument();
    expect(within(row).getByText('Sent automatically')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Alert donors' })).toHaveAttribute('href', '/alerts/new');
    expect(await faults(container)).toEqual([]);
  });

  it('lets an auditor read the alerts without a way to send one', async () => {
    open('/alerts', auditor, { 'GET /alerts?view=open&page=1': list });
    expect(await screen.findByRole('link', { name: 'ALT-2026-000003' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Alert donors' })).not.toBeInTheDocument();
  });

  it('shows how many donors an alert reaches before it is sent, and sends it for the request', async () => {
    const { sent } = open('/alerts/new?request=req-1', bank, {
      'GET /alerts/options': { cities: ['Lahore'], urgencies: ['URGENT', 'EMERGENCY'], rules: { nearbyKm: 50, maxDonors: 40, quietHours: 24, openHours: { URGENT: 24, EMERGENCY: 12 } } },
      'POST /alerts/preview': preview,
      'POST /alerts': alertPage(),
      'GET /alerts/alert-1': alertPage(),
    });
    const send = await screen.findByRole('button', { name: 'Send the alert to 14 donors' });
    expect(screen.getByText(MESSAGE)).toBeInTheDocument();
    expect(screen.getByText(/2 donors more would match but were alerted in the last 24 hours/)).toBeInTheDocument();
    await userEvent.click(send);
    expect(await screen.findByText('The alert was sent.')).toBeInTheDocument();
    expect(sent('POST /alerts')).toEqual([{ requestId: 'req-1' }]);
  });

  it('will not send an alert that reaches nobody', async () => {
    open('/alerts/new?request=req-1', bank, {
      'GET /alerts/options': { cities: ['Lahore'], urgencies: ['URGENT', 'EMERGENCY'], rules: { nearbyKm: 50, maxDonors: 40, quietHours: 24, openHours: { URGENT: 24, EMERGENCY: 12 } } },
      'POST /alerts/preview': { ...preview, donors: 0, withAccount: 0, byGroup: [], cities: [], resting: 0 },
    });
    expect(await screen.findByText(/Nobody can be alerted right now/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send the alert' })).toBeDisabled();
  });

  it('shows who was asked, without a phone number or CNIC, and takes an answer given by phone', async () => {
    const { container, sent } = open('/alerts/alert-1', bank, {
      'GET /alerts/alert-1': alertPage(),
      'POST /alerts/alert-1/deliveries/del-2': alertPage({
        deliveries: alertPage().deliveries.map((d) => (d.id === 'del-2' ? { ...d, response: 'COMING', respondedAt: '2026-12-22T04:05:00.000Z', byStaff: true } : d)),
      }),
    });
    expect(await screen.findByRole('link', { name: 'Ayesha Khan' })).toHaveAttribute('href', '/donors/donor-2');
    expect(screen.getByText('No account: reach by phone')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/03\d{2}[- ]?\d{7}|\d{5}-\d{7}-\d/);

    await userEvent.click(screen.getByRole('button', { name: 'Ayesha Khan is coming' }));
    expect(await screen.findByText('Noted: Ayesha Khan is coming.')).toBeInTheDocument();
    expect(sent('POST /alerts/alert-1/deliveries/del-2')).toEqual([{ response: 'COMING' }]);
    expect(screen.getByText('By phone, typed in by staff')).toBeInTheDocument();
    expect(await faults(container)).toEqual([]);
  });

  it('gives an auditor the same page with nothing to press', async () => {
    open('/alerts/alert-1', auditor, { 'GET /alerts/alert-1': alertPage() });
    expect(await screen.findByRole('link', { name: 'Noman Farooq' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /is coming|cannot come|Close this alert/ })).not.toBeInTheDocument();
  });

  it('offers "Alert donors" on an urgent request that is still waiting', async () => {
    open('/requests/req-1', bank, { 'GET /requests/req-1': request(), 'GET /alerts/request/req-1': { alerts: [] } });
    expect(await screen.findByRole('link', { name: 'Alert donors' })).toHaveAttribute('href', '/alerts/new?request=req-1');
  });

  it('tells the hospital how many donors were asked, and nothing more', async () => {
    open('/requests/req-1', ward, {
      'GET /requests/req-1': request(),
      'GET /alerts/request/req-1': { alerts: [{ id: null, number: 'ALT-2026-000003', sentAt: '2026-12-22T03:43:00.000Z', automatic: true, open: true, endedBecause: null, counts }] },
    });
    expect(await screen.findByText(/14 donors asked on .*, automatically\. 3 coming, 2 cannot, 9 no answer yet, 1 gave blood since\./)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'ALT-2026-000003' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Alert donors' })).not.toBeInTheDocument();
  });
});

// -------------------------------------------------------------- Family circle

describe('The family circle', () => {
  it('lists the people in the circle, with the donor first', async () => {
    const { container } = open('/family', donor, { 'GET /family': circle() });
    expect(await screen.findByText('Ammi')).toBeInTheDocument();
    expect(screen.getByText('Only you can see this list.', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Lahore · May give blood today')).toBeInTheDocument();
    // Someone without a blood group cannot be matched yet.
    expect(screen.getByRole('button', { name: 'Find blood for Bilal' })).toBeDisabled();
    expect(await faults(container)).toEqual([]);
  });

  it('refuses a name that looks like a CNIC or a phone number, before anything is sent', async () => {
    const { sent } = open('/family', donor, { 'GET /family': circle() });
    await userEvent.type(await screen.findByLabelText('Name'), '35202-1234567-1');
    await userEvent.selectOptions(screen.getByLabelText('Who they are to you'), 'PARENT');
    await userEvent.click(screen.getByRole('button', { name: 'Add to my circle' }));
    expect(await screen.findByText('Enter a name only. Do not put a CNIC or a phone number here')).toBeInTheDocument();
    expect(sent('POST /family')).toEqual([]);
  });

  it('adds a person', async () => {
    const { sent } = open('/family', donor, {
      'GET /family': circle(),
      'POST /family': { id: 'fam-3', name: 'Dada', relation: 'GRANDPARENT', bloodGroup: 'B-', city: 'Lahore' },
    });
    await userEvent.type(await screen.findByLabelText('Name'), 'Dada');
    await userEvent.selectOptions(screen.getByLabelText('Who they are to you'), 'GRANDPARENT');
    await userEvent.selectOptions(screen.getByLabelText('Blood group'), 'B-');
    await userEvent.click(screen.getByRole('button', { name: 'Add to my circle' }));
    expect(await screen.findByText('Dada is in your circle.')).toBeInTheDocument();
    // The city starts as the donor's own.
    expect(sent('POST /family')).toEqual([{ name: 'Dada', relation: 'GRANDPARENT', bloodGroup: 'B-', city: 'Lahore' }]);
    expect(screen.getByRole('button', { name: 'Find blood for Dada' })).toBeEnabled();
  });

  it('finds blood for a person: safe groups, the circle, stock as levels, donors as a rough number', async () => {
    const { container } = open('/family', donor, { 'GET /family': circle(), 'GET /family/fam-1/match': match });
    await userEvent.click(await screen.findByRole('button', { name: 'Find blood for Ammi' }));
    expect(await screen.findByRole('heading', { name: 'Blood for Ammi' })).toBeInTheDocument();
    expect(screen.getByText('You may give blood today.')).toBeInTheDocument();
    expect(screen.getByText('None in stock')).toBeInTheDocument();
    expect(screen.getByText('Fewer than 5 registered donors with a safe group could give today.')).toBeInTheDocument();
    expect(screen.getByText('1 person has no blood group saved yet, and could not be checked.')).toBeInTheDocument();
    // Levels and bands only: no count of bags, no donor's name.
    expect(container.textContent).not.toMatch(/\d+ bags?/);
    expect(await faults(container)).toEqual([]);
  });

  it('asks before removing a person', async () => {
    const { sent } = open('/family', donor, { 'GET /family': circle(), 'DELETE /family/fam-1': null });
    await userEvent.click(await screen.findByRole('button', { name: 'Remove Ammi' }));
    expect(sent('DELETE /family/fam-1')).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Yes, remove Ammi' }));
    expect(await screen.findByText('Ammi was removed from your circle.')).toBeInTheDocument();
    expect(sent('DELETE /family/fam-1')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Find blood for Ammi' })).not.toBeInTheDocument();
  });

  it('says so when the circle is full', async () => {
    const members = Array.from({ length: 12 }, (_, index) => ({ id: `fam-${index}`, name: `Person ${index}`, relation: 'FRIEND', bloodGroup: 'O+', city: null }));
    open('/family', donor, { 'GET /family': circle({ members }) });
    expect(await screen.findByText('A circle holds up to 12 people. Remove someone to add another.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add to my circle' })).not.toBeInTheDocument();
  });
});

// ------------------------------------------------- Thalassaemia, for a hospital

describe('A hospital and a thalassaemia care plan', () => {
  const list = { total: 1, page: 1, pageSize: 20, view: 'active', items: [planForHospital()] };

  it('lists its patients with how many regular donors each has', async () => {
    const { container } = open('/thalassaemia', ward, { 'GET /care-plans?view=active&page=1': list });
    const row = (await screen.findByRole('link', { name: 'PLAN-2026-000004' })).closest('tr')!;
    expect(within(row).getByText('MR-2019-00311')).toBeInTheDocument();
    expect(within(row).getByText('2 of 4')).toBeInTheDocument();
    expect(within(row).getByText('2 more needed')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Register a patient' })).toHaveAttribute('href', '/thalassaemia/new');
    expect(await faults(container)).toEqual([]);
  });

  it('checks the form before sending, then registers the patient', async () => {
    const { sent } = open('/thalassaemia/new', ward, { 'POST /care-plans': planForHospital(), 'GET /care-plans/plan-1': planForHospital() });
    await userEvent.click(await screen.findByRole('button', { name: 'Register patient' }));
    expect(await screen.findByText("Choose the patient's blood group")).toBeInTheDocument();
    expect(sent('POST /care-plans')).toEqual([]);

    const next = addDays(today(), 10);
    await userEvent.type(screen.getByLabelText("Patient's hospital number"), 'MR-2019-00311');
    await userEvent.selectOptions(screen.getByLabelText("Patient's blood group"), 'B+');
    await userEvent.type(screen.getByLabelText('Date of the next transfusion'), next);
    // The page works out the size of the panel while the form is filled in.
    expect(screen.getByText(/This schedule needs a panel of 4 regular donors/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Register patient' }));
    expect(await screen.findByText('The patient is registered. The blood bank can now invite regular donors.')).toBeInTheDocument();
    expect(sent('POST /care-plans')).toEqual([{ patientRef: 'MR-2019-00311', bloodGroup: 'B+', unitsPerVisit: 1, intervalDays: 28, nextVisitOn: next, notes: null }]);
  });

  it('points to the plan a patient already has', async () => {
    open('/thalassaemia/new', ward, {
      'POST /care-plans': { status: 409, body: { error: 'This patient already has a care plan (PLAN-2026-000004)', planId: 'plan-1' } },
    });
    await userEvent.type(await screen.findByLabelText("Patient's hospital number"), 'MR-2019-00311');
    await userEvent.selectOptions(screen.getByLabelText("Patient's blood group"), 'B+');
    await userEvent.type(screen.getByLabelText('Date of the next transfusion'), addDays(today(), 10));
    await userEvent.click(screen.getByRole('button', { name: 'Register patient' }));
    expect(await screen.findByRole('link', { name: 'Open that plan' })).toHaveAttribute('href', '/thalassaemia/plan-1');
  });

  it('shows whether a donor is ready for each transfusion, and never who', async () => {
    const { container, calls } = open('/thalassaemia/plan-1', ward, { 'GET /care-plans/plan-1': planForHospital() });
    expect(await screen.findByText('1 donor ready')).toBeInTheDocument();
    expect(screen.getByText('None ready')).toBeInTheDocument();
    expect(screen.getByText('No donor yet')).toBeInTheDocument();
    expect(container.textContent).not.toContain('Noman');
    expect(screen.queryByRole('heading', { name: /Regular donors for this patient/ })).not.toBeInTheDocument();
    // The list of donors to invite is not even asked for.
    expect(calls.map((call) => call.line).filter((line) => line.includes('candidates'))).toEqual([]);
    expect(await faults(container)).toEqual([]);
  });

  it('records a transfusion', async () => {
    const { sent } = open('/thalassaemia/plan-1', ward, {
      'GET /care-plans/plan-1': planForHospital(),
      'POST /care-plans/plan-1/visit': planForHospital({ visitsDone: 5, lastVisitOn: today() }),
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Record a transfusion' }));
    await userEvent.click(screen.getByRole('button', { name: 'Record transfusion' }));
    expect(await screen.findByText(/recorded\. The next one is planned\./)).toBeInTheDocument();
    expect(sent('POST /care-plans/plan-1/visit')).toEqual([{ givenOn: today() }]);
  });

  it('opens the request form with the patient filled in', async () => {
    open('/thalassaemia/plan-1', ward, { 'GET /care-plans/plan-1': planForHospital() });
    const link = await screen.findByRole('link', { name: 'Request blood for this patient' });
    expect(link).toHaveAttribute('href', '/requests/new?patient=MR-2019-00311&group=B%2B&bags=1&reason=THALASSAEMIA');
    await userEvent.click(link);
    expect(await screen.findByLabelText("Patient's hospital number")).toHaveValue('MR-2019-00311');
    expect(screen.getByLabelText("Patient's blood group")).toHaveValue('B+');
    expect(screen.getByLabelText('What is the blood needed for?')).toHaveValue('THALASSAEMIA');
  });

  it('asks before ending a plan', async () => {
    const { sent } = open('/thalassaemia/plan-1', ward, {
      'GET /care-plans/plan-1': planForHospital(),
      'POST /care-plans/plan-1/status': planForHospital({ status: 'ENDED', schedule: [], can: { edit: false, recordVisit: false, pause: false, resume: true, end: false, invite: false } }),
    });
    await userEvent.click(await screen.findByRole('button', { name: 'End the plan' }));
    expect(sent('POST /care-plans/plan-1/status')).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Yes, end the plan' }));
    expect(await screen.findByText('The plan has ended. Its donors were set free.')).toBeInTheDocument();
    expect(sent('POST /care-plans/plan-1/status')).toEqual([{ status: 'ENDED' }]);
    expect(screen.getByRole('button', { name: 'Start the plan again' })).toBeInTheDocument();
  });
});

// --------------------------------------------- Thalassaemia, for the blood bank

describe('The blood bank and a patient\'s regular donors', () => {
  const routes = { 'GET /care-plans/plan-1': plan(), 'GET /care-plans/plan-1/candidates?panel=3-2': candidates };

  it('shows the panel, whose turn it is, and the donors worth inviting', async () => {
    const { container } = open('/thalassaemia/plan-1', bank, routes);
    expect(await screen.findByRole('heading', { name: 'Regular donors for this patient (2 of 4)' })).toBeInTheDocument();
    expect(screen.getByText('Gives 22 Dec 2026 to 27 Dec 2026')).toBeInTheDocument();
    expect(screen.getByText('Safe for B+')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Invite Usman Tariq' })).toBeInTheDocument();
    expect(screen.getByText('1 more donor is needed.', { exact: false })).toBeInTheDocument();
    // The hospital's buttons are not here.
    expect(screen.queryByRole('button', { name: 'Record a transfusion' })).not.toBeInTheDocument();
    expect(await faults(container)).toEqual([]);
  });

  it('invites a suggested donor', async () => {
    const { sent } = open('/thalassaemia/plan-1', bank, { ...routes, 'POST /care-plans/plan-1/panel': plan() });
    await userEvent.click(await screen.findByRole('button', { name: 'Invite Usman Tariq' }));
    expect(await screen.findByText('Usman Tariq was invited.')).toBeInTheDocument();
    expect(sent('POST /care-plans/plan-1/panel')).toEqual([{ donorId: 'donor-3' }]);
  });

  it('records a yes given by phone', async () => {
    const { sent } = open('/thalassaemia/plan-1', bank, { ...routes, 'POST /care-plans/plan-1/panel/mem-2': plan() });
    await userEvent.click(await screen.findByRole('button', { name: 'Ayesha Khan said yes' }));
    expect(await screen.findByText('Noted: Ayesha Khan said yes.')).toBeInTheDocument();
    expect(sent('POST /care-plans/plan-1/panel/mem-2')).toEqual([{ status: 'ACTIVE' }]);
  });

  it('lets an auditor read the panel without changing it', async () => {
    const { calls } = open('/thalassaemia/plan-1', auditor, { 'GET /care-plans/plan-1': plan({ can: { ...plan().can, invite: false } }) });
    expect(await screen.findByRole('link', { name: 'Ayesha Khan' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /said yes|Take .* off|Invite/ })).not.toBeInTheDocument();
    expect(calls.map((call) => call.line).filter((line) => line.includes('candidates'))).toEqual([]);
  });
});

// ---------------------------------------------- Thalassaemia, for a regular donor

describe('A donor and the regular donor programme', () => {
  it('explains the promise before the donor joins', async () => {
    const { container, sent } = open('/thalassaemia', donor, {
      'GET /care-plans/mine': programme({ regularDonor: false }),
      'PUT /care-plans/programme': { regularDonor: true },
    });
    expect(await screen.findByText('You give blood about every 12 weeks, three or four times a year.')).toBeInTheDocument();
    expect(await faults(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Join the regular donor programme' }));
    expect(await screen.findByText(/You have joined the regular donor programme/)).toBeInTheDocument();
    expect(sent('PUT /care-plans/programme')).toEqual([{ regularDonor: true }]);
  });

  it('shows an invitation without anything that could name the patient, and takes the answer', async () => {
    const { container, sent } = open('/thalassaemia', donor, {
      'GET /care-plans/mine': programme({ memberships: [invitation] }),
      'POST /care-plans/mine/mem-7/respond': null,
    });
    expect(await screen.findByRole('heading', { name: /A patient needs a regular donor like you/ })).toBeInTheDocument();
    expect(screen.getByText(/needs B\+ blood every 4 weeks/)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/MR-\d|PLAN-\d/);
    await userEvent.click(screen.getByRole('button', { name: 'Yes, I will be a regular donor' }));
    expect(await screen.findByText(/You are on the panel/)).toBeInTheDocument();
    expect(sent('POST /care-plans/mine/mem-7/respond')).toEqual([{ accept: true }]);
  });

  it('tells a panel member when their next turn is', async () => {
    open('/thalassaemia', donor, {
      'GET /care-plans/mine': programme({
        memberships: [{ ...invitation, status: 'ACTIVE', nextTurn: { giveFrom: '2026-12-22', giveTo: '2026-12-27', transfusionOn: '2026-12-29' } }],
      }),
    });
    expect(await screen.findByText('Your next turn: give blood between 22 Dec 2026 and 27 Dec 2026.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Step down from this panel' })).toBeInTheDocument();
  });
});

// ------------------------------------------------------------ Small helpers

describe('Words and sums', () => {
  it('says "every 4 weeks" when the days divide evenly', () => {
    expect(everyText(28)).toBe('every 4 weeks');
    expect(everyText(21)).toBe('every 3 weeks');
    expect(everyText(30)).toBe('every 30 days');
  });

  it('works out the size of a panel the way the server does', () => {
    const schedule = (unitsPerVisit: string, intervalDays: string) => ({ unitsPerVisit, intervalDays, nextVisitOn: '', notes: '' });
    expect(donorsNeeded(schedule('1', '28'))).toBe(4);
    expect(donorsNeeded(schedule('2', '21'))).toBe(9);
    expect(donorsNeeded(schedule('1', '42'))).toBe(3);
    expect(donorsNeeded(schedule('1', '5'))).toBeNull();
  });
});
