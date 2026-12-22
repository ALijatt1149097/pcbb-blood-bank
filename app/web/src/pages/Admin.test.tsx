// Tests for the admin control panel, the activity log and the site settings,
// drawn the way each role meets them. A stand-in answers for the API, so
// these check what the screens show and send. The rules themselves are
// tested where they live: app/api/src/admin.test.ts.
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { User } from '../api';
import { App } from '../App';
import { AuthProvider } from '../auth';
import type { AdminHospital, AdminOverview, AdminSettings, AdminUser, AuditLine, IssuedCode } from '../lib/admin';

// ------------------------------------------------------------- Made-up data

const person = (role: User['role'], fullName: string): User => ({
  id: `user-${role}`, email: `${role.toLowerCase()}@example.com`, fullName, role, hospital: null, nadraVerified: false,
});
const admin = person('SUPER_ADMIN', 'Amna Admin');
const auditor = person('AUDITOR', 'Asad Auditor');
const bank = person('BANK_STAFF', 'Bilal Bank');

const account = (over: Partial<AdminUser> = {}): AdminUser => ({
  id: 'acc-1', email: 'sadia.rehman@example.com', fullName: 'Sadia Rehman', role: 'HOSPITAL_STAFF',
  hospital: { id: 'h1', name: 'City General Hospital' }, status: 'ACTIVE', disabledAt: null, disabledReason: null,
  codePending: false, codeExpiresAt: null, identityVerified: false, donorId: null,
  lastLoginAt: '2026-12-22T09:00:00.000Z', passwordChangedAt: '2026-12-22T08:00:00.000Z', createdAt: '2026-12-21T08:00:00.000Z', isYou: false, ...over,
});
const line = (over: Partial<AuditLine> = {}): AuditLine => ({
  id: 'line-1', at: '2026-12-22T09:00:00.000Z', action: 'LOGIN', entity: 'User', entityId: null, detail: null, ip: '203.0.113.7',
  by: { id: 'acc-1', fullName: 'Sadia Rehman', role: 'HOSPITAL_STAFF' }, ...over,
});
const hospitals: { items: AdminHospital[] } = {
  items: [
    { id: 'h1', name: 'City General Hospital', city: 'Lahore', accounts: 2, requests: 5, createdAt: '2026-12-21T08:00:00.000Z' },
    { id: 'h2', name: 'Indus Children’s Hospital', city: 'Karachi', accounts: 0, requests: 0, createdAt: '2026-12-22T08:00:00.000Z' },
  ],
};
const part = { ok: true, ms: 6, problem: null };
const overview: AdminOverview = {
  health: {
    checkedAt: '2026-12-22T09:00:00.000Z',
    api: { ok: true, version: '4e5a749', startedAt: '2026-12-22T08:00:00.000Z', uptimeSeconds: 3600, node: 'v22', memoryMb: 138 },
    database: { ...part, sizeBytes: 9_750_000 },
    idService: part,
  },
  accounts: { total: 8, off: 1, waiting: 2, staff: 7, byRole: { SUPER_ADMIN: 1, BANK_STAFF: 1, LAB_TECH: 1, HOSPITAL_STAFF: 3, AUDITOR: 1, PARTNER_SHOP: 0, DONOR: 1 } },
  records: { hospitals: 4, donors: 301, donations: 714, bags: 121, requests: 9, auditLines: 12 },
  lastDay: { since: '2026-12-21T09:00:00.000Z', signIns: 2, failedSignIns: 1, refusedSignIns: 0, identityFailures: 0, newAccounts: 0, adminChanges: 8, problems: 1 },
  signInsByDay: [{ day: '2026-12-22', ok: 2, failed: 1 }],
  site: { announcementOn: false, registrationOpen: true },
  recentChanges: [line({ id: 'c1', action: 'ADMIN_HOSPITAL_ADDED', detail: 'Indus Children’s Hospital, Karachi', by: { id: admin.id, fullName: admin.fullName, role: 'SUPER_ADMIN' } })],
};
const settings: AdminSettings = {
  announcement: { enabled: false, text: '', tone: 'INFO' },
  registration: { open: true, message: '' },
  history: { announcement: null, registration: null },
  limits: { textLength: 240 },
};
const issued = (user: AdminUser): IssuedCode => ({ user, code: 'AKJ6-SZHS-53UZ', expiresAt: '2026-12-23T09:00:00.000Z', validHours: 24 });
const page = <T,>(items: T[]) => ({ items, total: items.length, page: 1, pageSize: 25 });
const quietSite = { announcement: null, registrationOpen: true, registrationMessage: null };

// ------------------------------------------------------- A stand-in for the API

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
type Answer = unknown | ((body: Record<string, unknown>) => unknown);

/** Answers from a table of "METHOD /path" lines. { status, body } is sent as that error. Every call is kept. */
function open(path: string, user: User | null, routes: Record<string, Answer> = {}) {
  const calls: { line: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const asked = `${init?.method ?? 'GET'} ${String(input).replace(/^\/api/, '')}`;
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    calls.push({ line: asked, body });
    if (asked === 'GET /auth/session') return json({ user });
    const found = routes[asked] ?? (asked === 'GET /public/site' ? quietSite : undefined);
    if (found === undefined) return json({ error: `The test has no answer for ${asked}` }, 404);
    const answer = typeof found === 'function' ? (found as (b: Record<string, unknown>) => unknown)(body) : found;
    const failure = answer as { status?: number; body?: unknown };
    return typeof failure?.status === 'number' && failure.body ? json(failure.body, failure.status) : json(answer);
  });
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
  return { ...view, calls, sent: (asked: string) => calls.filter((call) => call.line === asked).map((call) => call.body) };
}

const menuNames = () => within(screen.getByRole('navigation', { name: 'Main' })).getAllByRole('link').map((link) => link.textContent);
async function faults(container: HTMLElement) {
  const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  return results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
}

afterEach(() => vi.unstubAllGlobals());

// ------------------------------------------------------------- Who gets in

describe('who gets the admin screens', () => {
  it('gives the super admin the Admin menu and the overview', async () => {
    const { container } = open('/admin', admin, { 'GET /admin/overview': overview });
    expect(await screen.findByRole('heading', { name: 'System health' })).toBeInTheDocument();
    expect(menuNames()).toContain('Admin');
    expect(menuNames()).not.toContain('Activity log');
    expect(screen.getAllByText('Working')).toHaveLength(3);
    expect(screen.getByRole('link', { name: '4e5a749' })).toBeInTheDocument();
    expect(await faults(container)).toEqual([]);
  });

  it('says in words which part is not answering', async () => {
    const down: AdminOverview = { ...overview, health: { ...overview.health, idService: { ok: false, ms: null, problem: 'No answer within 3 seconds' } } };
    open('/admin', admin, { 'GET /admin/overview': down });
    expect(await screen.findByText('Not answering')).toBeInTheDocument();
    expect(screen.getByText(/No answer within 3 seconds/)).toBeInTheDocument();
  });

  it('gives the auditor the activity log but not the admin panel', async () => {
    const { calls } = open('/admin', auditor, { 'GET /audit?page=1': page([line()]) });
    await waitFor(() => expect(menuNames()).toContain('Activity log'));
    expect(menuNames()).not.toContain('Admin');
    expect(screen.queryByRole('heading', { name: 'Admin control panel' })).not.toBeInTheDocument();
    expect(calls.some((call) => call.line.includes('/admin/'))).toBe(false);
  });

  it('gives blood bank staff neither', async () => {
    const { calls } = open('/activity', bank);
    await screen.findByRole('navigation', { name: 'Main' });
    expect(menuNames()).not.toContain('Admin');
    expect(menuNames()).not.toContain('Activity log');
    expect(screen.queryByRole('heading', { name: 'Activity log' })).not.toBeInTheDocument();
    expect(calls.some((call) => call.line.includes('/audit'))).toBe(false);
  });
});

// ------------------------------------------------------------------ Accounts

describe('staff accounts', () => {
  it('lists accounts with their state in words', async () => {
    const { container } = open('/admin/accounts', admin, {
      'GET /admin/users?role=STAFF&page=1': page([account(), account({ id: 'acc-2', fullName: 'Imran Qureshi', email: 'imran@example.com', status: 'WAITING', lastLoginAt: null })]),
    });
    const row = (await screen.findByRole('link', { name: 'Imran Qureshi' })).closest('tr')!;
    expect(within(row).getByText('No password yet')).toBeInTheDocument();
    expect(await faults(container)).toEqual([]);
  });

  it('creates an account and shows the one-time code, never a password', async () => {
    const made = account({ status: 'WAITING', codePending: true });
    const { sent } = open('/admin/accounts/new', admin, { 'GET /admin/hospitals': hospitals, 'POST /admin/users': issued(made) });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Full name'), 'Sadia Rehman');
    await user.type(screen.getByLabelText('Login ID (their email)'), 'sadia.rehman@example.com');
    await user.selectOptions(screen.getByLabelText('Role'), 'HOSPITAL_STAFF');
    await user.selectOptions(await screen.findByLabelText('Hospital'), 'h1');
    expect(screen.queryByLabelText(/password/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByTestId('one-time-code')).toHaveTextContent('AKJ6-SZHS-53UZ');
    expect(sent('POST /admin/users')).toEqual([{ fullName: 'Sadia Rehman', email: 'sadia.rehman@example.com', role: 'HOSPITAL_STAFF', hospitalId: 'h1' }]);
  });

  it('points at the box that is wrong and sends nothing', async () => {
    const { sent } = open('/admin/accounts/new', admin, { 'GET /admin/hospitals': hospitals });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Full name'), 'Sadia Rehman');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText(/Enter a valid email address/)).toBeInTheDocument();
    expect(screen.getByLabelText('Login ID (their email)')).toHaveFocus();
    expect(sent('POST /admin/users')).toEqual([]);
  });

  it('asks for the admin’s own password before making another super admin', async () => {
    const made = account({ role: 'SUPER_ADMIN', hospital: null, status: 'WAITING' });
    const { sent } = open('/admin/accounts/new', admin, {
      'GET /admin/hospitals': hospitals,
      'POST /admin/users': (body: Record<string, unknown>) =>
        body.adminPassword === 'right-Password-1' ? issued(made)
        : body.adminPassword ? { status: 403, body: { error: 'That is not your password', code: 'CONFIRM_PASSWORD' } }
        : { status: 403, body: { error: 'Confirm your password', code: 'CONFIRM_PASSWORD' } },
    });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Full name'), 'Sadia Rehman');
    await user.type(screen.getByLabelText('Login ID (their email)'), 'sadia.rehman@example.com');
    await user.selectOptions(screen.getByLabelText('Role'), 'SUPER_ADMIN');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByRole('heading', { name: 'Confirm it is you' })).toBeInTheDocument();
    expect(screen.getByLabelText('Your password')).toHaveFocus();
    await user.type(screen.getByLabelText('Your password'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Confirm and go ahead' }));
    expect(await screen.findByText('That is not your password')).toBeInTheDocument();
    expect(screen.queryByTestId('one-time-code')).not.toBeInTheDocument();

    await user.clear(screen.getByLabelText('Your password'));
    await user.type(screen.getByLabelText('Your password'), 'right-Password-1');
    await user.click(screen.getByRole('button', { name: 'Confirm and go ahead' }));
    expect(await screen.findByTestId('one-time-code')).toBeInTheDocument();
    expect(sent('POST /admin/users').map((body) => body.adminPassword)).toEqual([undefined, 'wrong', 'right-Password-1']);
  });

  it('turns an account off with a reason, after asking', async () => {
    const { sent, container } = open('/admin/accounts/acc-1', admin, {
      'GET /admin/users/acc-1': { user: account(), recent: [line()] },
      'GET /admin/hospitals': hospitals,
      'POST /admin/users/acc-1/disable': { user: account() },
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Turn account off…' }));
    expect(sent('POST /admin/users/acc-1/disable')).toEqual([]);
    await user.type(screen.getByLabelText('Reason (optional)'), 'Moved to another hospital');
    await user.click(screen.getByRole('button', { name: 'Turn account off' }));

    expect(await screen.findByText(/can no longer sign in/)).toBeInTheDocument();
    expect(sent('POST /admin/users/acc-1/disable')).toEqual([{ reason: 'Moved to another hospital' }]);
    expect(await faults(container)).toEqual([]);
  });

  it('does not let an admin turn off or reset their own account', async () => {
    open('/admin/accounts/me', admin, {
      'GET /admin/users/me': { user: account({ id: 'me', fullName: admin.fullName, role: 'SUPER_ADMIN', hospital: null, isYou: true }), recent: [] },
      'GET /admin/hospitals': hospitals,
    });
    await screen.findByRole('heading', { name: admin.fullName, level: 1 });
    expect(screen.queryByRole('button', { name: 'Turn account off…' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reset password' })).not.toBeInTheDocument();
  });
});

// ----------------------------------------------------------------- Hospitals

describe('hospitals', () => {
  it('lets a hospital be removed only while nothing uses it', async () => {
    const { sent } = open('/admin/hospitals', admin, { 'GET /admin/hospitals': hospitals, 'DELETE /admin/hospitals/h2': {} });
    const user = userEvent.setup();
    expect(await screen.findByRole('button', { name: 'Remove City General Hospital' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Remove Indus Children’s Hospital' }));
    expect(sent('DELETE /admin/hospitals/h2')).toEqual([]);
    expect(screen.getByRole('button', { name: 'Keep it' })).toBeInTheDocument();
  });

  it('adds a hospital', async () => {
    const { sent } = open('/admin/hospitals', admin, { 'GET /admin/hospitals': hospitals, 'POST /admin/hospitals': {} });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Name of the hospital'), 'Shifa Hospital');
    await user.type(screen.getByRole('textbox', { name: 'City' }), 'Islamabad');
    await user.click(screen.getByRole('button', { name: 'Add hospital' }));
    expect(await screen.findByText(/Shifa Hospital is added/)).toBeInTheDocument();
    expect(sent('POST /admin/hospitals')).toEqual([{ name: 'Shifa Hospital', city: 'Islamabad' }]);
  });
});

// ------------------------------------------------------------- Site settings

describe('site settings', () => {
  it('saves an announcement and shows how it will look first', async () => {
    const { sent, container } = open('/admin/settings', admin, { 'GET /admin/settings': settings, 'PUT /admin/settings/announcement': {} });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Message'), 'O negative is running low.');
    await user.click(screen.getByRole('radio', { name: /Urgent/ }));
    await user.click(screen.getByLabelText(/Show this announcement on the site/));
    expect(within(screen.getByRole('complementary', { name: 'Announcement' })).getByText('Urgent:')).toBeInTheDocument();
    expect(await faults(container)).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Save announcement' }));
    await waitFor(() => expect(sent('PUT /admin/settings/announcement')).toEqual([{ enabled: true, text: 'O negative is running low.', tone: 'URGENT' }]));
  });

  it('pauses sign-up', async () => {
    const { sent } = open('/admin/settings', admin, { 'GET /admin/settings': settings, 'PUT /admin/settings/registration': {} });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('radio', { name: /Paused/ }));
    await user.click(screen.getByRole('button', { name: 'Save sign-up setting' }));
    await waitFor(() => expect(sent('PUT /admin/settings/registration')).toHaveLength(1));
    expect(sent('PUT /admin/settings/registration')[0].open).toBe(false);
  });
});

describe('what visitors see of the settings', () => {
  it('shows the announcement as plain text, never as markup', async () => {
    const text = '<img src=x onerror=alert(1)> <b>Blood drive</b> on Friday';
    const { container } = open('/login', null, { 'GET /public/site': { announcement: { text, tone: 'INFO' }, registrationOpen: true, registrationMessage: null } });
    const bar = await screen.findByRole('complementary', { name: 'Announcement' });
    expect(bar).toHaveTextContent(text);
    expect(bar.querySelector('img, b')).toBeNull();
    expect(container.querySelector('img[src="x"]')).toBeNull();
  });

  it('shows no bar when there is no announcement', async () => {
    open('/login', null);
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(screen.queryByRole('complementary', { name: 'Announcement' })).not.toBeInTheDocument();
  });

  it('tells a visitor that sign-up is paused, with the admin’s words', async () => {
    open('/register', null, { 'GET /public/site': { announcement: null, registrationOpen: false, registrationMessage: 'Back on Monday.' } });
    expect(await screen.findByText('Sign-up is paused')).toBeInTheDocument();
    expect(screen.getByText(/Back on Monday\./)).toBeInTheDocument();
  });
});

// -------------------------------------------------------------- Activity log

describe('activity log', () => {
  const lines = [
    line(),
    line({ id: 'line-2', action: 'LOGIN_FAILED', by: null, detail: 'someone@example.com' }),
    line({ id: 'line-3', action: 'SOMETHING_NEW_HAPPENED' }),
  ];

  it('says what happened in plain words, and keeps the code name beside it', async () => {
    const { container } = open('/activity', auditor, { 'GET /audit?page=1': page(lines) });
    expect(await screen.findByText('Signed in')).toBeInTheDocument();
    expect(screen.getByText('LOGIN_FAILED')).toBeInTheDocument();
    expect(screen.getByText(/Sign-in failed/)).toBeInTheDocument();
    expect(screen.getByText('Not signed in')).toBeInTheDocument();
    // An action this screen has no words for is still shown.
    expect(screen.getByText('SOMETHING_NEW_HAPPENED')).toBeInTheDocument();
    // The auditor gets names, not links into the admin panel.
    expect(screen.queryByRole('link', { name: 'Sadia Rehman' })).not.toBeInTheDocument();
    expect(await faults(container)).toEqual([]);
  });

  it('asks the server again when a filter is chosen', async () => {
    const { calls } = open('/activity', admin, {
      'GET /audit?page=1': page(lines),
      'GET /audit?page=1&group=ADMIN': page([]),
      'GET /audit?page=1&group=ADMIN&problems=1': page([]),
    });
    const user = userEvent.setup();
    await screen.findByText('Signed in');
    await user.click(screen.getByRole('button', { name: 'Admin changes' }));
    expect(await screen.findByText('No line matches. Try fewer filters.')).toBeInTheDocument();
    const box = screen.getByLabelText('Only what was refused or failed');
    await user.click(box);
    expect(box).toBeChecked();
    await waitFor(() => expect(calls.map((call) => call.line)).toContain('GET /audit?page=1&group=ADMIN&problems=1'));
  });
});

// -------------------------------------------------------- Setting a password

describe('a new member of staff sets their password', () => {
  it('sends the login ID, the code and the password, then goes to sign in', async () => {
    const { sent } = open('/set-password', null, { 'POST /auth/set-password': {} });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Login ID (your email)'), 'sadia.rehman@example.com');
    await user.type(screen.getByLabelText('One-time code'), 'AKJ6-SZHS-53UZ');
    await user.type(screen.getByLabelText('New password'), 'garden-Window-58');
    await user.type(screen.getByLabelText('New password again'), 'garden-Window-58');
    await user.click(screen.getByRole('button', { name: 'Set password' }));
    expect(await screen.findByText(/Your password is set/)).toBeInTheDocument();
    expect(sent('POST /auth/set-password')).toEqual([{ email: 'sadia.rehman@example.com', code: 'AKJ6-SZHS-53UZ', newPassword: 'garden-Window-58' }]);
  });

  it('shows the server’s refusal for a wrong code', async () => {
    open('/set-password', null, { 'POST /auth/set-password': { status: 400, body: { error: 'That code is not right, or it has run out' } } });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Login ID (your email)'), 'sadia.rehman@example.com');
    await user.type(screen.getByLabelText('One-time code'), 'AAAA-BBBB-CCCC');
    await user.type(screen.getByLabelText('New password'), 'garden-Window-58');
    await user.type(screen.getByLabelText('New password again'), 'garden-Window-58');
    await user.click(screen.getByRole('button', { name: 'Set password' }));
    expect(await screen.findByText('That code is not right, or it has run out')).toBeInTheDocument();
  });
});
