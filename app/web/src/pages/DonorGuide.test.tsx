// Tests for the donor guide: the rules it states, that its two tools give
// the right answers, that nothing typed into them is sent anywhere, and
// that it has no accessibility faults a machine can find.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addDays } from '../lib/eligibility';
import { today } from '../lib/format';
import { donor, expectHeadingsInOrder, expectNoAxeFaults, fakeApi, renderAt } from '../test-helpers';

/** Opens the guide and waits until it is drawn (it is fetched the first time it is opened). */
async function openGuide() {
  const view = renderAt('/donate');
  await screen.findByRole('heading', { level: 1, name: 'Before you give blood' });
  return view;
}

afterEach(() => vi.unstubAllGlobals());

describe('donor guide', () => {
  it('opens without signing in, names itself in the tab, and says it is a demo', async () => {
    fakeApi();
    await openGuide();
    // The title is set a moment after the page is drawn, so wait for it.
    await waitFor(() => expect(document.title).toBe('Donor guide · PCBB'));
    expect(screen.getAllByText(/organisation, people and records are all made up/).length).toBeGreaterThan(0);
  });

  it('states the four rules, with the numbers the server gives', async () => {
    fakeApi();
    await openGuide();
    const rule = (label: string) => screen.getByText(label).closest('div')!;
    expect(rule('Age')).toHaveTextContent('18 to 64');
    expect(rule('Between donations')).toHaveTextContent('12 weeks');
    expect(rule('Haemoglobin')).toHaveTextContent('12.5 g/dL');
    expect(rule('A usual donation')).toHaveTextContent('450 mL');
  });

  it('marks itself in the menu, and leads back to the parts of the home page', async () => {
    fakeApi();
    await openGuide();
    const menu = within(screen.getAllByRole('navigation', { name: 'Main' })[0]!);
    expect(menu.getByRole('link', { name: 'Donor guide' })).toHaveAttribute('aria-current', 'page');
    expect(menu.getByRole('link', { name: 'Platform' })).toHaveAttribute('href', '/#platform');
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Become a donor' })).toHaveAttribute('href', '/register');
  });

  it('does not invite someone who is signed in to sign up again', async () => {
    fakeApi({ user: donor });
    await openGuide();
    expect((await screen.findAllByRole('link', { name: /Open (your )?dashboard/ })).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: 'Become a donor' })).not.toBeInTheDocument();
  });
});

describe('blood group tool', () => {
  it('starts on O+ and answers for the group that is picked', async () => {
    fakeApi();
    await openGuide();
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
    await openGuide();
    await check('30');
    expect(await screen.findByText(/Yes, your age and timing are right/)).toBeInTheDocument();
  });

  it('says from which day someone can give again', async () => {
    fakeApi();
    await openGuide();
    await check('30', addDays(today(), -80));
    expect(await screen.findByText(/Not yet\. You can give again from/)).toBeInTheDocument();
    expect(screen.getByText(/That is 4 days from today/)).toBeInTheDocument();
  });

  it('explains the age limits kindly', async () => {
    fakeApi();
    await openGuide();
    await check('16');
    expect(await screen.findByText(/Donors must be at least 18/)).toBeInTheDocument();
    await check('70');
    expect(await screen.findByText(/accepts donors until they turn 65/)).toBeInTheDocument();
  });

  it('asks for the age when it is missing, and puts the keyboard on the box', async () => {
    fakeApi();
    await openGuide();
    await check('');
    expect(await screen.findByText('Enter your age in whole years, for example 32')).toBeInTheDocument();
    expect(screen.getByLabelText('Your age')).toHaveFocus();
    expect(screen.getByLabelText('Your age')).toHaveAttribute('aria-invalid', 'true');
  });

  it('never sends what was typed to the server', async () => {
    const calls = fakeApi();
    await openGuide();
    await check('30', addDays(today(), -10));
    await screen.findByText(/Not yet/);
    // Who is signed in, the site's announcement, the totals. Nothing about the visitor.
    expect(calls.sort()).toEqual(['/api/auth/session', '/api/public/site', '/api/public/summary']);
  });
});

describe('accessibility', () => {
  it('has no faults that axe can find', async () => {
    fakeApi();
    const { container } = await openGuide();
    await expectNoAxeFaults(container);
  });

  it('uses headings in order, without skipping a level', async () => {
    fakeApi();
    await openGuide();
    expectHeadingsInOrder(screen.getAllByRole('heading'));
  });
});
