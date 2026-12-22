// Tests for invites, the university leaderboard and "reached a hospital":
// what each screen shows, what it sends, that no friend or donor is ever
// named, and that a machine finds no accessibility faults.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { User } from '../api';
import type { CommunityInfo, LeaderboardInfo } from '../lib/community';
import { donor, expectHeadingsInOrder, expectNoAxeFaults, renderAt } from '../test-helpers';

const staff: User = { id: 'u2', email: 'staff@example.com', fullName: 'Bilal Khan', role: 'BANK_STAFF', hospital: null, nadraVerified: true };

const campuses = [
  { id: 'ku', name: 'University of Karachi', city: 'Karachi' },
  { id: 'ned', name: 'NED University of Engineering and Technology', city: 'Karachi' },
  { id: 'lums', name: 'Lahore University of Management Sciences', city: 'Lahore' },
];

function community(change: Partial<CommunityInfo> = {}): CommunityInfo {
  return {
    invite: {
      code: 'MBYGES4G',
      friends: [
        { joinedOn: '2026-11-16', donated: true },
        { joinedOn: '2026-12-18', donated: false },
      ],
      joined: 2,
      donated: 1,
      points: 50,
      invited: null,
      canEnterCode: true,
      enterCodeUntil: '2027-01-05',
      rules: { inviterPoints: 50, friendPoints: 50, windowDays: 14 },
    },
    campus: {
      current: campuses[0]!,
      standing: { listed: true, rank: 2, of: 17, members: 7, donations: 14, needs: 0 },
      changeFrom: null,
      changeDays: 30,
      options: campuses,
    },
    impact: {
      donations: 3,
      reached: 1,
      unseen: 1,
      updates: [{ donatedOn: '2026-08-24', reachedOn: '2026-09-02', hospital: 'City General Hospital', city: 'Lahore', isNew: true }],
    },
    ...change,
  };
}

const board: LeaderboardInfo = {
  period: 'year',
  from: '2026-01-01',
  minMembers: 3,
  standings: [
    { campusId: 'buitems', name: 'BUITEMS', city: 'Quetta', rank: 1, members: 11, donors: 10, donations: 16 },
    { campusId: 'ku', name: 'University of Karachi', city: 'Karachi', rank: 2, members: 7, donors: 7, donations: 14 },
  ],
  gettingStarted: 8,
  universities: 27,
  countedAt: '2026-12-22T00:00:00.000Z',
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

interface Call {
  path: string;
  method: string;
  body: unknown;
}

/** Stands in for the API. `answers` can replace the answer for "METHOD /path". */
function fakeApi({ user = null, info = community(), answers = {} }: { user?: User | null; info?: CommunityInfo; answers?: Record<string, () => Response> } = {}) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ path, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const special = answers[`${method} ${path}`];
    if (special) return special();
    if (path === '/api/auth/session') return json({ user });
    if (path === '/api/community' && method === 'GET') return user?.role === 'DONOR' ? json(info) : json({ error: 'Please sign in' }, 401);
    if (path === '/api/community/unseen') return json({ unseen: info.impact.unseen });
    if (path === '/api/community/impact/seen') return new Response(null, { status: 204 });
    if (path.startsWith('/api/leaderboard')) return json({ ...board, period: path.includes('period=all') ? 'all' : 'year', from: path.includes('period=all') ? null : board.from });
    if (path === '/api/invites/MBYGES4G') return json({ valid: true, code: 'MBYGES4G' });
    if (path.startsWith('/api/invites/')) return json({ error: 'This invite is not known' }, 404);
    return json({ error: 'Not found' }, 404);
  });
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('community page', () => {
  async function open(options: Parameters<typeof fakeApi>[0] = {}) {
    const calls = fakeApi({ user: donor, ...options });
    const view = renderAt('/community');
    await screen.findByRole('heading', { level: 1, name: 'Community' });
    await screen.findByRole('heading', { name: 'Invite friends' });
    return { calls, view };
  }

  it('is for donors: a visitor is sent to sign in', async () => {
    fakeApi();
    renderAt('/community');
    expect(await screen.findByRole('heading', { name: /Sign in/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Invite friends' })).not.toBeInTheDocument();
  });

  it('says where the blood went, and marks the updates as seen', async () => {
    const { calls } = await open();
    const part = within(screen.getByRole('region', { name: 'Where your blood went' }));
    expect(part.getByText(/1 of your 3 donations/)).toBeInTheDocument();
    expect(part.getByText('Reached City General Hospital, Lahore')).toBeInTheDocument();
    expect(part.getByText('New')).toBeInTheDocument();
    await waitFor(() => expect(calls.some((c) => c.path === '/api/community/impact/seen' && c.method === 'POST')).toBe(true));
  });

  it('shows the invite link and counts friends without naming them', async () => {
    await open();
    const part = within(screen.getByRole('region', { name: 'Invite friends' }));
    expect(part.getByLabelText('Your invite link')).toHaveValue(`${window.location.origin}/invite/MBYGES4G`);
    expect(part.getByText('friends joined').parentElement).toHaveTextContent('2');
    expect(part.getByText('has given blood').parentElement).toHaveTextContent('1');
    expect(part.getByText('points earned').parentElement).toHaveTextContent('50');
    expect(part.getByText(/A friend joined on 16 Nov 2026/)).toBeInTheDocument();
    expect(part.getByText(/Friends are not named here/)).toBeInTheDocument();
    const whatsApp = part.getByRole('link', { name: /Send on WhatsApp/ });
    expect(whatsApp.getAttribute('href')).toContain('https://wa.me/?text=');
    expect(decodeURIComponent(whatsApp.getAttribute('href')!)).toContain('/invite/MBYGES4G');
  });

  it("sends a friend's code, and shows the refusal in words when it is not accepted", async () => {
    const { calls } = await open({
      answers: { 'POST /api/community/invite/accept': () => json({ error: 'This is your own invite code' }, 422) },
    });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Did a friend invite you? Enter their code'), 'k7qm-2xpd');
    await user.click(screen.getByRole('button', { name: 'Use this code' }));
    expect(await screen.findByText('This is your own invite code')).toBeInTheDocument();
    expect(calls.find((c) => c.path === '/api/community/invite/accept')?.body).toEqual({ code: 'K7QM2XPD' });
  });

  it('shows the university with its place, and lets the donor leave it', async () => {
    const left = community({ campus: { ...community().campus, current: null, standing: null, changeFrom: '2027-01-21' } });
    const { calls } = await open({ answers: { 'PUT /api/community/campus': () => json(left.campus) } });
    const part = within(screen.getByRole('region', { name: 'Your university' }));
    expect(part.getByText('University of Karachi')).toBeInTheDocument();
    expect(part.getByText(/of 17 universities this year, with 14 donations from 7 members/)).toHaveTextContent('2nd');
    const user = userEvent.setup();
    await user.click(part.getByText('Change or leave'));
    await user.click(part.getByRole('button', { name: 'Leave University of Karachi' }));
    await waitFor(() => expect(calls.find((c) => c.path === '/api/community/campus')?.body).toEqual({ campusId: null }));
  });

  it('offers a choice of university to a donor who has none', async () => {
    const none = community({ campus: { ...community().campus, current: null, standing: null } });
    const joined = community().campus;
    const { calls } = await open({ info: none, answers: { 'PUT /api/community/campus': () => json(joined) } });
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText('Which university do you give blood for?'), 'lums');
    await user.click(screen.getByRole('button', { name: 'Join Lahore University of Management Sciences' }));
    await waitFor(() => expect(calls.find((c) => c.path === '/api/community/campus')?.body).toEqual({ campusId: 'lums' }));
  });

  it('shows the number of new updates in the menu', async () => {
    await open();
    const link = await screen.findByRole('link', { name: /Community/ });
    await waitFor(() => expect(link).toHaveTextContent('1'));
  });

  it('has its headings in order and no accessibility faults', async () => {
    const { view } = await open();
    expectHeadingsInOrder(screen.getAllByRole('heading'));
    await expectNoAxeFaults(view.container);
  });
});

describe('leaderboard', () => {
  async function open(path = '/leaderboard', options: Parameters<typeof fakeApi>[0] = {}) {
    const calls = fakeApi(options);
    const view = renderAt(path);
    await screen.findByRole('heading', { level: 1, name: /Which university/ });
    await screen.findByRole('table');
    return { calls, view };
  }

  it('opens without signing in and ranks universities, never people', async () => {
    await open();
    await waitFor(() => expect(document.title).toContain('leaderboard'));
    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(rows[1]).toHaveTextContent('BUITEMS');
    expect(rows[1]).toHaveTextContent('16');
    expect(rows[2]).toHaveTextContent('University of Karachi');
    expect(screen.getByText(/no donor is named here/)).toBeInTheDocument();
    expect(screen.getByText(/the universities are real, the numbers are made up/)).toBeInTheDocument();
    expect(screen.getByText(/8 more universities are getting started/)).toBeInTheDocument();
  });

  it('switches between this year and all time with links', async () => {
    const { calls } = await open('/leaderboard?period=all');
    expect(calls.some((c) => c.path === '/api/leaderboard?period=all')).toBe(true);
    expect(screen.getByRole('link', { name: 'All time' })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('link', { name: 'This year' })).toHaveAttribute('href', '/leaderboard');
  });

  it("marks a signed-in donor's own university", async () => {
    await open('/leaderboard', { user: donor });
    const row = (await screen.findByText('Your university')).closest('tr')!;
    expect(row).toHaveTextContent('University of Karachi');
  });

  it('does not ask for a donor record when nobody is signed in', async () => {
    const { calls } = await open();
    expect(calls.some((c) => c.path === '/api/community')).toBe(false);
  });

  it('has its headings in order and no accessibility faults', async () => {
    const { view } = await open();
    expectHeadingsInOrder(screen.getAllByRole('heading'));
    await expectNoAxeFaults(view.container);
  });
});

describe('invite page', () => {
  async function open(code = 'MBYGES4G', options: Parameters<typeof fakeApi>[0] = {}) {
    const calls = fakeApi(options);
    const view = renderAt(`/invite/${code}`);
    await screen.findByRole('heading', { level: 1 });
    return { calls, view };
  }

  it('invites a visitor to join, keeps the code for sign-up, and never says who invited', async () => {
    const { calls } = await open();
    expect(screen.getByRole('heading', { level: 1, name: 'A friend invited you to give blood' })).toBeInTheDocument();
    const user = userEvent.setup();
    const button = screen.getByRole('button', { name: /Create my account/ });
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    expect(localStorage.getItem('pcbb.invite')).toContain('MBYGES4G');
    // The check asks about the code only. Nothing about the inviter comes back.
    expect(calls.filter((c) => c.path.startsWith('/api/invites/'))).toEqual([{ path: '/api/invites/MBYGES4G', method: 'GET', body: undefined }]);
  });

  it('says so when the code is not known, and still lets the visitor sign up', async () => {
    await open('ZZZZZZZZ');
    expect(await screen.findByRole('heading', { level: 1, name: 'This invite link does not work' })).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Create an account/ }));
    // A code that is not known is not carried into sign-up.
    expect(localStorage.getItem('pcbb.invite')).toBeNull();
  });

  it('lets a signed-in donor use the invite straight away', async () => {
    const { calls } = await open('MBYGES4G', {
      user: donor,
      answers: { 'POST /api/community/invite/accept': () => json(community().invite, 201) },
    });
    const user = userEvent.setup();
    const button = await screen.findByRole('button', { name: 'Use this invite' });
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    expect(await screen.findByText(/You joined through this invite/)).toBeInTheDocument();
    expect(calls.find((c) => c.path === '/api/community/invite/accept')?.body).toEqual({ code: 'MBYGES4G' });
    expect(screen.getByRole('link', { name: 'Open Community' })).toHaveAttribute('href', '/community');
  });

  it('tells staff that invites are for donor accounts', async () => {
    await open('MBYGES4G', { user: staff });
    expect(await screen.findByText(/Invites are for donor accounts/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Use this invite' })).not.toBeInTheDocument();
  });

  it('has its headings in order and no accessibility faults', async () => {
    const { view } = await open();
    expectHeadingsInOrder(screen.getAllByRole('heading'));
    await expectNoAxeFaults(view.container);
  });
});
