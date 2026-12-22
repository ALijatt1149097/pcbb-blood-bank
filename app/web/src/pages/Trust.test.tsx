// Tests for the trust mark and the share picture on a public appeal: who
// sees the mark, that only its presence is public, how the blood bank gives
// and takes it back, and that the picture comes with words for people who
// cannot see it.
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { User } from '../api';
import { App } from '../App';
import { AuthProvider } from '../auth';
import type { Appeal, AppealDetail, AppealViewer } from '../lib/appeals';
import { today } from '../lib/format';
import { expectNoAxeFaults } from '../test-helpers';

const bank: User = { id: 'u-bank', email: 'bank@example.com', fullName: 'Bilal Bank', role: 'BANK_STAFF', hospital: null, nadraVerified: false };

const appeal = (over: Partial<Appeal> = {}): Appeal => ({
  id: 'a1', number: 'APL-2026-000016', bloodGroup: 'AB-', unitsNeeded: 3, unitsDonated: 0, unitsStillNeeded: 3, urgency: 'EMERGENCY',
  reason: 'TRAUMA', neededBy: today(), hospitalName: 'City General Hospital', city: 'Lahore', postedBy: 'PERSON', checkedByBank: false, donorsOffered: 1,
  takingOffers: true, state: 'OPEN', postedAt: new Date().toISOString(), ...over,
});
const nothing: AppealViewer['can'] = { edit: false, close: false, withdraw: false, decline: false, askDonors: false, report: false, remove: false, restore: false };
const staff: AppealViewer = {
  isOwner: false, offer: null, canOffer: false, whyNot: null, contact: null, offers: null, directRequestsLeft: null, reported: false, removeNote: null, request: null,
  moderation: { postedByName: 'Noor Butt', contactPhone: '0347-*****63', removedBy: null, closedAt: null, reports: [] },
  can: { ...nothing, remove: true },
};
const page = (viewer: AppealViewer | null, over: Partial<Appeal> = {}): AppealDetail => ({ ...appeal(over), viewer });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Answers from a table of "METHOD /path" lines. A function is asked again on every call. */
function open(path: string, user: User | null, routes: Record<string, unknown | (() => unknown)>) {
  const lines: string[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const line = `${init?.method ?? 'GET'} ${String(input).replace(/^\/api/, '')}`;
    lines.push(line);
    if (line === 'GET /auth/session') return json({ user });
    const found = routes[line];
    if (found === undefined) return json({ error: `The test has no answer for ${line}` }, 404);
    return json(typeof found === 'function' ? (found as () => unknown)() : found);
  });
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
  return { lines, ...view };
}

afterEach(() => vi.unstubAllGlobals());

describe('Checked by the blood bank', () => {
  it('is not shown on an appeal nobody checked', async () => {
    open('/appeals/a1', null, { 'GET /appeals/a1': page(null) });
    expect(await screen.findByText('Posted by a verified person')).toBeVisible();
    expect(screen.queryByText('Checked by the blood bank')).toBeNull();
  });

  it('is shown to a visitor on the page of a checked appeal, and on the board', async () => {
    const { unmount } = open('/appeals/a1', null, { 'GET /appeals/a1': page(null, { checkedByBank: true }) });
    expect(await screen.findByText('Checked by the blood bank')).toBeVisible();
    unmount();

    const board = { total: 2, page: 1, pageSize: 20, open: 2, cities: [], items: [appeal({ checkedByBank: true }), appeal({ id: 'a2', bloodGroup: 'B+' })] };
    open('/appeals', null, { 'GET /appeals': board });
    await screen.findByText('Checked by the blood bank');
    const lines = screen.getAllByRole('listitem');
    const withMark = lines.filter((line) => within(line).queryByText('Checked by the blood bank'));
    expect(withMark).toHaveLength(1);
    expect(withMark[0]).toHaveTextContent('AB-');
  });

  it('is given by the blood bank with one button, and taken back with another', async () => {
    let checked = false;
    const { lines } = open('/appeals/a1', bank, {
      'GET /appeals/a1': () => page(staff, { checkedByBank: checked }),
      'POST /appeals/a1/check': () => ((checked = true), { checkedByBank: true }),
      'POST /appeals/a1/uncheck': () => ((checked = false), { checkedByBank: false }),
    });
    const user = userEvent.setup();
    const panel = within(await screen.findByRole('region', { name: 'For the blood bank' }));
    expect(panel.getByText(/Phone the hospital first/)).toBeVisible();

    await user.click(panel.getByRole('button', { name: 'Mark as checked' }));
    expect(await panel.findByRole('button', { name: 'Take the mark back' })).toBeVisible();
    expect(lines).toContain('POST /appeals/a1/check');
    expect(screen.getByText(/now carries the “Checked by the blood bank” mark/)).toBeVisible();

    await user.click(panel.getByRole('button', { name: 'Take the mark back' }));
    expect(await panel.findByRole('button', { name: 'Mark as checked' })).toBeVisible();
    expect(lines).toContain('POST /appeals/a1/uncheck');
  });

  it('offers no such button to a visitor', async () => {
    open('/appeals/a1', null, { 'GET /appeals/a1': page(null) });
    await screen.findByText('Posted by a verified person');
    expect(screen.queryByRole('button', { name: 'Mark as checked' })).toBeNull();
  });
});

describe('The share picture', () => {
  it('is shown with the share buttons, described in words, and can be saved', async () => {
    const { container } = open('/appeals/a1', null, { 'GET /appeals/a1': page(null) });
    const picture = await screen.findByRole('img', { name: /Share picture: AB- blood needed, 3 bags at City General Hospital, Lahore/ });
    expect(picture).toHaveAttribute('src', '/api/share/appeals/a1/card.png?v=open-3-plain');
    expect(picture.getAttribute('alt')).toContain('demo system');
    const save = screen.getByRole('link', { name: /Save the picture/ });
    expect(save).toHaveAttribute('href', '/api/share/appeals/a1/card.png?v=open-3-plain');
    expect(save).toHaveAttribute('download');
    await waitFor(() => expect(container.querySelector('figure')).not.toBeNull());
    await expectNoAxeFaults(container);
  });

  it('is not offered once the appeal has ended', async () => {
    open('/appeals/a1', null, { 'GET /appeals/a1': page(null, { state: 'FULFILLED', takingOffers: false }) });
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('img', { name: /Share picture/ })).toBeNull();
  });
});
