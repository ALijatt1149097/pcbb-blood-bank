// Tests for the screens of "Continue with Google": the button, the one more
// step for a Google account PCBB does not know yet, and the Google parts of
// My account. A stand-in answers for the API, so these check what the
// screens show and send. The rules themselves (what Google's answer must
// hold, who may connect what) are tested where they live:
// app/api/src/google.test.ts.
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AccountInfo, User } from '../api';
import { App } from '../App';
import { AuthProvider } from '../auth';

const sara: User = { id: 'u1', email: 'sara@gmail.com', fullName: 'Sara Malik', role: 'DONOR', hospital: null, nadraVerified: true };
const ON = { enabled: true, pending: null };
const WAITING = { enabled: true, pending: { email: 'sara@gmail.com' } };

const account = (over: Partial<AccountInfo['user']> = {}): AccountInfo => ({
  user: { ...sara, cnic: '35202-*******-1', passwordChangedAt: '2026-12-01T00:00:00.000Z', hasRecoveryCode: true, hasPassword: true, google: null, ...over },
  donor: null,
  donations: [],
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
type Answer = unknown | ((body: Record<string, unknown>) => unknown);

/**
 * Answers the app's calls from a table of "METHOD /path" lines. An answer of
 * the form { status, body } is sent as that error. `who.user` is who is
 * signed in, and a test may change it while the screen is open.
 */
function open(path: string, routes: Record<string, Answer> = {}, user: User | null = null) {
  const who = { user };
  const calls: { line: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const line = `${init?.method ?? 'GET'} ${String(input).replace(/^\/api/, '')}`;
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    calls.push({ line, body });
    if (line === 'GET /auth/session') return json({ user: who.user });
    const found = routes[line];
    if (found === undefined) return json({ error: 'Not found' }, 404);
    const answer = typeof found === 'function' ? (found as (b: Record<string, unknown>) => unknown)(body) : found;
    const failure = answer as { status?: number; body?: unknown };
    if (typeof failure?.status === 'number' && failure.body) return json(failure.body, failure.status);
    return answer === undefined ? new Response(null, { status: 204 }) : json(answer);
  });
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
  return { ...view, who, calls, sent: (line: string) => calls.filter((call) => call.line === line).map((call) => call.body) };
}

/** Makes the page believe it runs inside the PCBB Android app. */
function insideTheApp() {
  vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Linux; Android 15) Chrome/131 Mobile PCBBAndroid/1.0');
}

async function faults(container: HTMLElement) {
  const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  return results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
}

const googleButton = () => screen.queryByRole('link', { name: 'Continue with Google' });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------- The button

describe('the Continue with Google button', () => {
  it('is on the sign-in page when the server has Google sign-in switched on', async () => {
    const { container } = open('/login', { 'GET /auth/google': ON });
    const button = await screen.findByRole('link', { name: 'Continue with Google' });
    // A plain link to our own server. Nothing is loaded from Google.
    expect(button).toHaveAttribute('href', '/api/auth/google/start');
    expect(container.querySelector('script[src*="google"], iframe, img[src*="google"]')).toBeNull();
    expect(await faults(container)).toEqual([]);
  });

  it('is not there when Google sign-in is switched off, and the page works as before', async () => {
    open('/login', { 'GET /auth/google': { enabled: false, pending: null } });
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeVisible();
    await waitFor(() => expect(googleButton()).toBeNull());
    expect(screen.queryByText('or')).toBeNull();
  });

  it('is not there when the server cannot say (an older server, or a failure)', async () => {
    const { calls } = open('/login');
    await waitFor(() => expect(calls.map((c) => c.line)).toContain('GET /auth/google'));
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeVisible();
    expect(googleButton()).toBeNull();
  });

  it('is hidden inside the Android app, where Google does not allow its sign-in page', async () => {
    insideTheApp();
    const { calls } = open('/login', { 'GET /auth/google': ON });
    await waitFor(() => expect(calls.map((c) => c.line)).toContain('GET /auth/google'));
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeVisible();
    expect(googleButton()).toBeNull();
  });

  it('remembers the page the person was trying to open', async () => {
    open('/account', { 'GET /auth/google': ON });
    const button = await screen.findByRole('link', { name: 'Continue with Google' });
    expect(button).toHaveAttribute('href', '/api/auth/google/start?next=%2Faccount');
  });

  it('is offered when creating an account too', async () => {
    open('/register', { 'GET /auth/google': ON });
    expect(await screen.findByRole('link', { name: 'Continue with Google' })).toHaveAttribute('href', '/api/auth/google/start');
  });

  it.each([
    ['cancelled', /You cancelled the Google sign-in/],
    ['expired', /ran out of time or was started somewhere else/],
    ['failed', /did not work this time/],
    ['unreachable', /could not reach Google/],
    ['unverified', /has not verified the email address/],
    ['off', /not available on this site/],
  ])('explains a Google sign-in that came back as "%s"', async (note, words) => {
    open(`/login?google=${note}`, { 'GET /auth/google': ON });
    expect(await screen.findByText(words)).toBeVisible();
    // The ordinary way in is still right there.
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeVisible();
  });

  it('ignores a note it does not know', async () => {
    open('/login?google=%3Cscript%3E', { 'GET /auth/google': ON });
    await screen.findByRole('link', { name: 'Continue with Google' });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

// ------------------------------------------------------------ One more step

describe('the one more step after Google', () => {
  const card = { cnic: '35202-1111111-1', dateOfBirth: '1990-05-05', cnicIssueDate: '2020-01-15', phone: '0300-1234567', bloodGroup: null };

  async function fillCard(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText('CNIC number'), '3520211111111');
    await user.type(screen.getByLabelText('Date of birth'), '1990-05-05');
    await user.type(screen.getByLabelText('Card date of issue'), '2020-01-15');
    await user.type(screen.getByLabelText('Mobile number'), '0300-1234567');
  }

  it('says which Google account it is and asks who the person is', async () => {
    const { container } = open('/register/google', { 'GET /auth/google': WAITING });
    expect(await screen.findByRole('heading', { level: 1, name: 'One more step' })).toBeVisible();
    expect(await screen.findByText('sara@gmail.com', { selector: 'strong' })).toBeVisible();
    expect(screen.getByRole('radio', { name: /I am new to PCBB/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /I already have a PCBB account/ })).not.toBeChecked();
    // No password is asked of a new person: Google stands in for it.
    expect(screen.queryByLabelText('Password')).toBeNull();
    expect(await faults(container)).toEqual([]);
  });

  it('names what is missing before anything is sent', async () => {
    const user = userEvent.setup();
    const { sent } = open('/register/google', { 'GET /auth/google': WAITING });
    await user.click(await screen.findByRole('button', { name: 'Create my account' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter all 13 digits of your CNIC');
    await fillCard(user);
    await user.click(screen.getByRole('button', { name: 'Create my account' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Tick the box to confirm these are your own details');
    expect(sent('POST /auth/google/register')).toEqual([]);
  });

  it('creates the account from the card details, shows the recovery code once, and goes on only when it is saved', async () => {
    const user = userEvent.setup();
    const view = open('/register/google', {
      'GET /auth/google': WAITING,
      'POST /auth/google/register': () => {
        view.who.user = sara;
        return { user: sara, recoveryCode: 'ABCDE-FGHJK-MNPQR-STUVW' };
      },
      'GET /stock/summary': { status: 403, body: { error: 'no' } },
    });
    await screen.findByRole('heading', { name: 'One more step' });
    await fillCard(user);
    await user.click(screen.getByRole('checkbox', { name: /These are my own details/ }));
    await user.click(screen.getByRole('button', { name: 'Create my account' }));

    expect(await screen.findByRole('heading', { name: 'Account created' })).toBeVisible();
    expect(view.sent('POST /auth/google/register')).toEqual([card]);
    expect(screen.getByTestId('recovery-code')).toHaveTextContent('ABCDE-FGHJK-MNPQR-STUVW');
    expect(screen.getByText(/There is\s+no password to remember/)).toBeVisible();
    const go = screen.getByRole('button', { name: 'Continue to my account' });
    expect(go).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: /I have saved my recovery code/ }));
    expect(go).toBeEnabled();
    expect(await faults(view.container)).toEqual([]);
  });

  it('shows the one message NADRA failures get', async () => {
    const user = userEvent.setup();
    open('/register/google', {
      'GET /auth/google': WAITING,
      'POST /auth/google/register': { status: 422, body: { error: 'We could not verify these details with NADRA. Check the CNIC, date of birth and card issue date, then try again' } },
    });
    await screen.findByRole('heading', { name: 'One more step' });
    await fillCard(user);
    await user.click(screen.getByRole('checkbox', { name: /These are my own details/ }));
    await user.click(screen.getByRole('button', { name: 'Create my account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('We could not verify these details with NADRA');
    // What was typed is still there to correct.
    expect(screen.getByLabelText('CNIC number')).toHaveValue('35202-1111111-1');
  });

  it('leads a person whose CNIC already has an account to "I already have a PCBB account"', async () => {
    const user = userEvent.setup();
    open('/register/google', {
      'GET /auth/google': WAITING,
      'POST /auth/google/register': { status: 409, body: { error: 'An account already exists for this CNIC. Choose "I already have a PCBB account" and sign in to it once to connect Google', code: 'ACCOUNT_EXISTS' } },
    });
    await screen.findByRole('heading', { name: 'One more step' });
    await fillCard(user);
    await user.click(screen.getByRole('checkbox', { name: /These are my own details/ }));
    await user.click(screen.getByRole('button', { name: 'Create my account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('An account already exists for this CNIC');
    expect(screen.getByRole('radio', { name: /I already have a PCBB account/ })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Connect Google and sign in' })).toBeVisible();
  });

  it('connects an existing account with its login ID and password', async () => {
    const user = userEvent.setup();
    const view = open('/register/google', {
      'GET /auth/google': WAITING,
      'POST /auth/google/connect': () => {
        view.who.user = sara;
        return sara;
      },
    });
    await user.click(await screen.findByRole('radio', { name: /I already have a PCBB account/ }));
    expect(screen.queryByLabelText('CNIC number')).toBeNull();
    await user.type(screen.getByLabelText('Login ID (your email)'), 'sara@example.com');
    await user.type(screen.getByLabelText('Password'), 'river-Stone-2026');
    await user.click(screen.getByRole('button', { name: 'Connect Google and sign in' }));
    await waitFor(() => expect(view.sent('POST /auth/google/connect')).toEqual([{ email: 'sara@example.com', password: 'river-Stone-2026' }]));
    // Signed in: the one more step is over.
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'One more step' })).toBeNull());
  });

  it('keeps a wrong password on the page as an ordinary mistake', async () => {
    const user = userEvent.setup();
    open('/register/google', {
      'GET /auth/google': WAITING,
      'POST /auth/google/connect': { status: 401, body: { error: 'Wrong email or password' } },
    });
    await user.click(await screen.findByRole('radio', { name: /I already have a PCBB account/ }));
    await user.type(screen.getByLabelText('Login ID (your email)'), 'sara@example.com');
    await user.type(screen.getByLabelText('Password'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Connect Google and sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong email or password');
    expect(screen.getByRole('heading', { name: 'One more step' })).toBeVisible();
  });

  it('asks to start again when the Google sign-in has run out of time', async () => {
    const user = userEvent.setup();
    open('/register/google', {
      'GET /auth/google': WAITING,
      'POST /auth/google/register': { status: 401, body: { error: 'Your Google sign-in has run out of time. Choose "Continue with Google" again', code: 'GOOGLE_SIGN_IN_GONE' } },
    });
    await screen.findByRole('heading', { name: 'One more step' });
    await fillCard(user);
    await user.click(screen.getByRole('checkbox', { name: /These are my own details/ }));
    await user.click(screen.getByRole('button', { name: 'Create my account' }));
    expect(await screen.findByRole('heading', { name: 'Start with Google' })).toBeVisible();
    expect(screen.getByText(/has run out of time/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Continue with Google' })).toBeVisible();
  });

  it('has nothing to work with when it is opened without a Google sign-in', async () => {
    const { container } = open('/register/google', { 'GET /auth/google': ON });
    expect(await screen.findByRole('heading', { name: 'Start with Google' })).toBeVisible();
    expect(screen.queryByLabelText('CNIC number')).toBeNull();
    expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute('href', '/login');
    expect(await faults(container)).toEqual([]);
  });

  it('lets the person back out and use a different Google account', async () => {
    const user = userEvent.setup();
    const { sent } = open('/register/google', { 'GET /auth/google': WAITING, 'POST /auth/google/cancel': undefined });
    await user.click(await screen.findByRole('button', { name: 'Use a different Google account' }));
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeVisible();
    expect(sent('POST /auth/google/cancel')).toHaveLength(1);
  });

  it('works inside the Android app, which signs in with Google its own way', async () => {
    insideTheApp();
    open('/register/google', { 'GET /auth/google': WAITING });
    expect(await screen.findByRole('heading', { name: 'One more step' })).toBeVisible();
    expect(screen.getByLabelText('CNIC number')).toBeVisible();
  });

  it('sends a person who is already signed in to their dashboard', async () => {
    open('/register/google', { 'GET /auth/google': ON }, sara);
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Start with Google' })).toBeNull());
    expect(screen.queryByRole('heading', { name: 'One more step' })).toBeNull();
  });
});

// ---------------------------------------------------------------- My account

describe('Google on My account', () => {
  const card = () => within(screen.getByRole('heading', { name: 'Sign in with Google' }).closest('section')!);

  it('offers to connect a Google account, after the current password', async () => {
    const user = userEvent.setup();
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const { sent, container } = open(
      '/account',
      { 'GET /auth/google': ON, 'GET /account': account(), 'POST /auth/google/link': { url: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=x' } },
      sara,
    );
    await screen.findByRole('heading', { name: 'Sign in with Google' });
    expect(await faults(container)).toEqual([]);
    await user.type(card().getByLabelText('Current password'), 'river-Stone-2026');
    await user.click(card().getByRole('button', { name: 'Connect a Google account' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/v2/auth?client_id=x'));
    expect(sent('POST /auth/google/link')).toEqual([{ currentPassword: 'river-Stone-2026' }]);
  });

  it('stays on the page when the password is wrong', async () => {
    const user = userEvent.setup();
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    open('/account', { 'GET /auth/google': ON, 'GET /account': account(), 'POST /auth/google/link': { status: 403, body: { error: 'Your current password is not correct' } } }, sara);
    await screen.findByRole('heading', { name: 'Sign in with Google' });
    await user.type(card().getByLabelText('Current password'), 'nope');
    await user.click(card().getByRole('button', { name: 'Connect a Google account' }));
    expect(await card().findByRole('alert')).toHaveTextContent('Your current password is not correct');
    expect(assign).not.toHaveBeenCalled();
  });

  it('shows which Google account is connected and lets the person disconnect it', async () => {
    const user = userEvent.setup();
    let connected = true;
    const { sent } = open(
      '/account',
      {
        'GET /auth/google': ON,
        'GET /account': () => account({ google: connected ? { email: 'sara@gmail.com', connectedAt: '2026-12-22T09:00:00.000Z' } : null }),
        'POST /auth/google/unlink': () => {
          connected = false;
          return undefined;
        },
      },
      sara,
    );
    await screen.findByRole('heading', { name: 'Sign in with Google' });
    expect(card().getByText('sara@gmail.com')).toBeVisible();
    expect(card().getByText(/since 22 Dec 2026/)).toBeVisible();
    await user.type(card().getByLabelText('Current password'), 'river-Stone-2026');
    await user.click(card().getByRole('button', { name: 'Disconnect Google' }));
    expect(await card().findByText(/Google is disconnected/)).toBeVisible();
    expect(sent('POST /auth/google/unlink')).toEqual([{ currentPassword: 'river-Stone-2026' }]);
    expect(card().getByRole('button', { name: 'Connect a Google account' })).toBeVisible();
  });

  it('says so when the person comes back from Google', async () => {
    open('/account?google=connected', { 'GET /auth/google': ON, 'GET /account': account({ google: { email: 'sara@gmail.com', connectedAt: null } }) }, sara);
    expect(await screen.findByText(/Your Google account is connected/)).toBeVisible();
  });

  it('explains a Google account that already opens another PCBB account', async () => {
    open('/account?google=taken', { 'GET /auth/google': ON, 'GET /account': account() }, sara);
    expect(await screen.findByText(/already opens a different PCBB account/)).toBeVisible();
  });

  it('shows nothing about Google on a site where it is switched off', async () => {
    open('/account', { 'GET /auth/google': { enabled: false, pending: null }, 'GET /account': account() }, sara);
    expect(await screen.findByRole('heading', { name: 'Change password' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Sign in with Google' })).toBeNull();
    expect(screen.queryByRole('heading', { name: /Add a password/ })).toBeNull();
  });

  it('does not offer to connect inside the Android app, and says where to do it', async () => {
    insideTheApp();
    open('/account', { 'GET /auth/google': ON, 'GET /account': account() }, sara);
    await screen.findByRole('heading', { name: 'Sign in with Google' });
    expect(card().queryByRole('button', { name: 'Connect a Google account' })).toBeNull();
    expect(card().getByText(/open PCBB in your phone's browser/)).toBeVisible();
  });

  describe('for a person who signs in with Google only', () => {
    const googleOnly = () => account({ hasPassword: false, passwordChangedAt: null, google: { email: 'sara@gmail.com', connectedAt: '2026-12-22T09:00:00.000Z' } });

    it('does not ask for a password that does not exist', async () => {
      const { container } = open('/account', { 'GET /auth/google': ON, 'GET /account': googleOnly() }, sara);
      await screen.findByRole('heading', { name: 'Sign in with Google' });
      expect(screen.getByText('No password. You sign in with Google')).toBeVisible();
      expect(screen.queryByLabelText('Current password')).toBeNull();
      for (const name of ['Change password', 'Change login ID', 'Recovery code']) {
        expect(screen.queryByRole('heading', { name })).toBeNull();
      }
      // Google is the only way in, so it cannot be taken away.
      expect(screen.queryByRole('button', { name: 'Disconnect Google' })).toBeNull();
      expect(card().getByText(/cannot be disconnected/)).toBeVisible();
      expect(await faults(container)).toEqual([]);
    });

    it('lets them add a password with the recovery code and shows the new code', async () => {
      const user = userEvent.setup();
      let hasPassword = false;
      const { sent } = open(
        '/account',
        {
          'GET /auth/google': ON,
          'GET /account': () => (hasPassword ? account({ google: { email: 'sara@gmail.com', connectedAt: null } }) : googleOnly()),
          'POST /account/password/first': () => {
            hasPassword = true;
            return { recoveryCode: 'VWXYZ-23456-ABCDE-FGHJK' };
          },
        },
        sara,
      );
      const form = within((await screen.findByRole('heading', { name: 'Add a password (optional)' })).closest('section')!);
      await user.click(form.getByRole('button', { name: 'Add password' }));
      expect(form.getByRole('alert')).toHaveTextContent('Enter your recovery code');
      await user.type(form.getByLabelText('Recovery code'), 'abcde-fghjk-mnpqr-stuvw');
      await user.type(form.getByLabelText('New password'), 'river-Stone-2026');
      await user.type(form.getByLabelText('New password again'), 'river-Stone-2026');
      await user.click(form.getByRole('button', { name: 'Add password' }));

      expect(await screen.findByRole('heading', { name: 'Password added' })).toBeVisible();
      expect(sent('POST /account/password/first')).toEqual([{ recoveryCode: 'abcde-fghjk-mnpqr-stuvw', newPassword: 'river-Stone-2026' }]);
      expect(screen.getByTestId('recovery-code')).toHaveTextContent('VWXYZ-23456-ABCDE-FGHJK');
      // With a password, the ordinary account changes are offered again.
      expect(await screen.findByRole('heading', { name: 'Change password' })).toBeVisible();
      expect(screen.getByRole('button', { name: 'Disconnect Google' })).toBeVisible();
    });
  });
});
