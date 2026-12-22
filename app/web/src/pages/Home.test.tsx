// Tests for the home page as a visitor meets it: what it says, where its
// links lead, that its two tools give the right answers, and that it has no
// accessibility faults a machine can find.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { User } from '../api';
import { App } from '../App';
import { AuthProvider } from '../auth';
import { addDays } from '../lib/eligibility';
import { today } from '../lib/format';
import { Home } from './Home';

const summary = {
  donors: 1234,
  donations: 5678,
  hospitals: 3,
  rules: { minAge: 18, maxAge: 65, daysBetweenDonations: 84, minHemoglobin: 12.5, usualVolumeMl: 450 },
  countedAt: '2026-12-22T00:00:00.000Z',
};
const donor: User = { id: 'u1', email: 'sara@example.com', fullName: 'Sara Malik', role: 'DONOR', hospital: null, nadraVerified: true };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Stands in for the API. `user` is who is signed in; `summaryWorks` false means the totals cannot be loaded. */
function fakeApi({ user = null, summaryWorks = true }: { user?: User | null; summaryWorks?: boolean } = {}) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const path = String(input);
    calls.push(path);
    if (path === '/api/auth/session') return json({ user });
    if (path === '/api/public/summary') return summaryWorks ? json(summary) : json({ error: 'Something went wrong on the server' }, 500);
    return json({ error: 'Not found' }, 404);
  });
  return calls;
}

function renderHome() {
  return render(
    <MemoryRouter>
      <AuthProvider>
        <Home />
      </AuthProvider>
    </MemoryRouter>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('home page for a visitor', () => {
  it('says what PCBB is in one main heading, and that it is a demo', async () => {
    fakeApi();
    renderHome();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Every donor verified. Every donation on record.');
    expect(screen.getAllByText(/All people and records are made up/).length).toBeGreaterThan(0);
    await screen.findByText('1,234');
  });

  it('offers sign in and create account, leading to the right screens', async () => {
    fakeApi();
    renderHome();
    await screen.findByText('1,234');
    const main = within(screen.getByRole('main'));
    expect(main.getByRole('link', { name: 'Become a donor' })).toHaveAttribute('href', '/register');
    for (const link of main.getAllByRole('link', { name: 'Sign in' })) expect(link).toHaveAttribute('href', '/login');
    expect(main.getByRole('link', { name: /Can't get in\?/ })).toHaveAttribute('href', '/recover');
    const banner = within(screen.getByRole('banner'));
    expect(banner.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    expect(banner.getAllByRole('link', { name: 'Create account' })[0]).toHaveAttribute('href', '/register');
  });

  it('shows the live totals from the server', async () => {
    fakeApi();
    renderHome();
    expect(await screen.findByText('1,234')).toBeInTheDocument();
    expect(screen.getByText('5,678')).toBeInTheDocument();
    expect(screen.getByText('donors on the register')).toBeInTheDocument();
  });

  it('still works when the totals cannot be loaded', async () => {
    fakeApi({ summaryWorks: false });
    renderHome();
    expect(await screen.findByText(/live figures cannot be loaded/)).toBeInTheDocument();
    // The rest of the page is there, with the standard rules.
    expect(screen.getByRole('link', { name: 'Become a donor' })).toBeInTheDocument();
    expect(screen.getByText(/Aged 18 to 64/)).toBeInTheDocument();
  });

  it('has a menu link for every part of the page, and every part exists', async () => {
    fakeApi();
    const { container } = renderHome();
    await screen.findByText('1,234');
    const menu = screen.getAllByRole('navigation', { name: 'On this page' })[0]!;
    const links = within(menu).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['What it does', 'How it works', 'Can I donate?', 'Your data', 'Questions']);
    for (const link of links) {
      const id = link.getAttribute('href')!.slice(1);
      expect(container.querySelector(`#${id}`), `a part with id "${id}"`).not.toBeNull();
    }
  });

  it('opens and closes the phone menu, also with the Escape key', async () => {
    fakeApi();
    renderHome();
    const user = userEvent.setup();
    const button = screen.getByRole('button', { name: 'Open menu' });
    expect(button).toHaveAttribute('aria-expanded', 'false');

    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button).toHaveAccessibleName('Close menu');

    await user.keyboard('{Escape}');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
  });
});

describe('blood group tool', () => {
  it('starts on O+ and answers for the group that is picked', async () => {
    fakeApi();
    renderHome();
    const user = userEvent.setup();
    expect(screen.getByRole('radio', { name: 'O positive' })).toBeChecked();
    expect(screen.getByText('O+ can give to 4 of the 8 groups and receive from 2.')).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'O negative' }));
    expect(screen.getByText(/O- is the universal donor/)).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'AB positive' }));
    expect(screen.getByText(/AB\+ is the universal recipient/)).toBeInTheDocument();
    // The answer is also there in words, for people who cannot see the chart.
    expect(screen.getByText('AB positive.')).toBeInTheDocument();
  });
});

describe('"can I donate today?" tool', () => {
  async function check(age: string, lastDonation?: string) {
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText('Your age'));
    if (age) await user.type(screen.getByLabelText('Your age'), age);
    if (lastDonation) await user.type(screen.getByLabelText('Your last blood donation'), lastDonation);
    await user.click(screen.getByRole('button', { name: 'Check' }));
  }

  it('says yes to an adult who has never donated', async () => {
    fakeApi();
    renderHome();
    await check('30');
    expect(await screen.findByText(/Yes, your age and timing are right/)).toBeInTheDocument();
  });

  it('says from which day someone can give again', async () => {
    fakeApi();
    renderHome();
    await check('30', addDays(today(), -80));
    expect(await screen.findByText(/Not yet\. You can give again from/)).toBeInTheDocument();
    expect(screen.getByText(/That is 4 days from today/)).toBeInTheDocument();
  });

  it('explains the age limits kindly', async () => {
    fakeApi();
    renderHome();
    await check('16');
    expect(await screen.findByText(/Donors must be at least 18/)).toBeInTheDocument();
    await check('70');
    expect(await screen.findByText(/accepts donors until they turn 65/)).toBeInTheDocument();
  });

  it('asks for the age when it is missing, and puts the keyboard on the box', async () => {
    fakeApi();
    renderHome();
    await check('');
    expect(await screen.findByText('Enter your age in whole years, for example 32')).toBeInTheDocument();
    expect(screen.getByLabelText('Your age')).toHaveFocus();
    expect(screen.getByLabelText('Your age')).toHaveAttribute('aria-invalid', 'true');
  });

  it('never sends what was typed to the server', async () => {
    const calls = fakeApi();
    renderHome();
    await check('30', addDays(today(), -10));
    await screen.findByText(/Not yet/);
    expect(calls.sort()).toEqual(['/api/auth/session', '/api/public/summary']);
  });
});

describe('home page for someone who is signed in', () => {
  it('offers the dashboard instead of sign in and create account', async () => {
    fakeApi({ user: donor });
    renderHome();
    expect((await screen.findAllByRole('link', { name: /Open (your )?dashboard/ })).length).toBeGreaterThan(0);
    expect(screen.getByText('Sara Malik')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Become a donor' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Create account' })).not.toBeInTheDocument();
  });
});

describe('accessibility', () => {
  it('has no faults that axe can find', async () => {
    fakeApi();
    const { container } = renderHome();
    await screen.findByText('1,234');
    const results = await axe.run(container, {
      // Colour contrast needs a real browser to measure. It is checked there
      // (see docs/hci/HOME-PAGE.md), not in this stand-in.
      rules: { 'color-contrast': { enabled: false } },
    });
    expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
  });

  it('uses headings in order, without skipping a level', async () => {
    fakeApi();
    renderHome();
    await screen.findByText('1,234');
    const levels = screen.getAllByRole('heading').map((h) => Number(h.tagName.slice(1)));
    expect(levels.filter((l) => l === 1)).toHaveLength(1);
    levels.reduce((previous, level) => {
      expect(level - previous, `a jump from h${previous} to h${level}`).toBeLessThanOrEqual(1);
      return level;
    }, 0);
  });
});

describe('addresses', () => {
  function renderApp(path: string, options?: Parameters<typeof fakeApi>[0]) {
    fakeApi(options);
    return render(
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>,
    );
  }

  it('shows the home page at /, without asking anyone to sign in', async () => {
    renderApp('/');
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Every donor verified.');
  });

  it('sends a visitor who opens the dashboard to sign in', async () => {
    renderApp('/dashboard');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('says so when an address does not exist, and offers the way home', async () => {
    renderApp('/no-such-page');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to the home page' })).toHaveAttribute('href', '/');
  });
});
