// Tests for the home page as a visitor meets it: what it says, where its
// links lead, that it stays an overview with no records on it, and that it
// has no accessibility faults a machine can find.
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { donor, expectHeadingsInOrder, expectNoAxeFaults, fakeApi, renderAt } from '../test-helpers';

const renderHome = () => renderAt('/');

afterEach(() => vi.unstubAllGlobals());

describe('home page for a visitor', () => {
  it('says what PCBB is in one main heading, gives its full name, and says it is a demo', async () => {
    fakeApi();
    renderHome();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Every donor verified. Every donation on record.');
    expect(screen.getAllByText(/Pakistan Central Blood Bank/).length).toBeGreaterThan(0);
    expect(document.title).toBe('PCBB · Pakistan Central Blood Bank');
    expect(screen.getAllByText(/organisation, people and records are all made up/).length).toBeGreaterThan(0);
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
    expect(main.getByRole('link', { name: 'Explore the platform' })).toHaveAttribute('href', '#platform');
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
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Become a donor' })).toBeInTheDocument();
    expect(screen.getByText(/Donors are aged 18 to 64/)).toBeInTheDocument();
  });

  it('is an overview: no record and no form on it, and the donor tools one click away', async () => {
    fakeApi();
    renderHome();
    await screen.findByText('1,234');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    for (const link of screen.getAllByRole('link', { name: /donor guide/i })) expect(link).toHaveAttribute('href', '/donate');
  });

  it('describes the platform, and all nine parts of it are built', async () => {
    fakeApi();
    renderHome();
    const platform = within(screen.getByRole('region', { name: 'Everything a blood bank runs on, in one system' }));
    const parts = platform.getAllByRole('heading', { level: 3 });
    expect(parts).toHaveLength(9);
    expect(platform.getByRole('heading', { name: /Blood stock/ })).toBeInTheDocument();
    expect(platform.getByRole('heading', { name: /Hospital requests/ })).toBeInTheDocument();
    // Stock and hospital requests were the last two. Nothing here is a promise any more.
    for (const part of parts) expect(part).not.toHaveTextContent('Coming next');
  });

  it('still marks what is planned but not built: screens to manage staff accounts', async () => {
    fakeApi();
    renderHome();
    const roles = within(screen.getByRole('region', { name: 'One workspace for each role' }));
    expect(roles.getAllByText('Coming next')).toHaveLength(1);
    expect(roles.getByText('Manage staff accounts on screen').closest('li')).toHaveTextContent('Coming next');
    expect(roles.getByText('Request blood for a patient').closest('li')).not.toHaveTextContent('Coming next');
    expect(roles.getByText('Track stock by blood group and expiry date').closest('li')).not.toHaveTextContent('Coming next');
  });

  it('has a workspace for each of the six roles', async () => {
    fakeApi();
    renderHome();
    const roles = within(screen.getByRole('region', { name: 'One workspace for each role' }));
    expect(roles.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Donor', 'Blood bank staff', 'Lab technician', 'Hospital staff', 'Auditor', 'Super admin',
    ]);
  });

  it('has a menu link for every part of the page, and every part exists', async () => {
    fakeApi();
    const { container } = renderHome();
    await screen.findByText('1,234');
    const menu = screen.getAllByRole('navigation', { name: 'Main' })[0]!;
    const links = within(menu).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['Platform', 'Who it is for', 'How it works', 'Security', 'Blood appeals', 'Donor guide']);
    for (const link of links) {
      const href = link.getAttribute('href')!;
      // A link that starts with # points at a part of this page. The appeals board and the donor guide are pages of their own.
      if (href.startsWith('#')) expect(container.querySelector(href), `a part with id "${href}"`).not.toBeNull();
      else expect(['/appeals', '/donate']).toContain(href);
    }
    // The footer lists the same parts, and each of those exists too.
    for (const link of within(screen.getByRole('navigation', { name: 'Platform' })).getAllByRole('link')) {
      expect(container.querySelector(link.getAttribute('href')!), link.textContent!).not.toBeNull();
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
    // The phone menu has every part of the page, also the one the top bar has no room for.
    const phoneMenu = screen.getAllByRole('navigation', { name: 'Main' })[1]!;
    expect(within(phoneMenu).getByRole('link', { name: 'Questions' })).toHaveAttribute('href', '#faq');

    await user.keyboard('{Escape}');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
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
    expect(screen.queryByRole('heading', { name: 'Where would you like to start?' })).not.toBeInTheDocument();
  });
});

describe('accessibility', () => {
  it('has no faults that axe can find', async () => {
    fakeApi();
    const { container } = renderHome();
    await screen.findByText('1,234');
    await expectNoAxeFaults(container);
  });

  it('uses headings in order, without skipping a level', async () => {
    fakeApi();
    renderHome();
    await screen.findByText('1,234');
    expectHeadingsInOrder(screen.getAllByRole('heading'));
  });
});

describe('addresses', () => {
  it('shows the home page at /, without asking anyone to sign in', async () => {
    fakeApi();
    renderAt('/');
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Every donor verified.');
  });

  it('sends a visitor who opens the dashboard to sign in', async () => {
    fakeApi();
    renderAt('/dashboard');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('says so when an address does not exist, and offers the way home', async () => {
    fakeApi();
    renderAt('/no-such-page');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to the home page' })).toHaveAttribute('href', '/');
  });
});
