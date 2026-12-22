// Tests for the simulated payment screens, with a stand-in for the API. The
// rules (who may pay, how much, and what counts as paid) are tested where
// they live: app/api/src/payments.test.ts.
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RequestDetail, User } from '../api';
import { App } from '../App';
import { AuthProvider } from '../auth';
import type { DueFee, Payment, PaymentsOverview } from '../lib/payments';
import { expectNoAxeFaults } from '../test-helpers';

const person = (role: User['role'], hospital: string | null = null): User => ({
  id: `user-${role}`, email: `${role.toLowerCase()}@example.com`, fullName: 'Hina Ward', role, hospital, nadraVerified: false,
});
const ward = person('HOSPITAL_STAFF', 'City General Hospital');
const bank = person('BANK_STAFF');

const fee: DueFee = { requestId: 'req-1', number: 'REQ-2026-000007', hospital: 'City General Hospital', hospitalCity: 'Lahore', bloodGroup: 'AB-', bags: 3, amountRupees: 4500 };
const payment = (over: Partial<Payment> = {}): Payment => ({
  id: 'pay-1', status: 'PAID', amountRupees: 4500, receiptNumber: 'RCT-2026-000012', cardLast4: '4242',
  createdAt: '2026-12-22T09:00:00.000Z', settledAt: '2026-12-22T09:01:00.000Z', startedBy: 'Hina Ward',
  request: { id: 'req-1', number: 'REQ-2026-000007', hospital: 'City General Hospital', hospitalCity: 'Lahore', bloodGroup: 'AB-', bags: 3 }, ...over,
});
const overview = (over: Partial<PaymentsOverview> = {}): PaymentsOverview => ({
  feePerBagRupees: 1500, canPay: true, due: [fee], dueCount: 1, dueRupees: 4500, paidRupees: 4500,
  receipts: { total: 1, page: 1, pageSize: 20, items: [payment()] }, ...over,
});

/** Answers the app from a table of "METHOD /path" lines, and keeps what was sent. */
function open(path: string, user: User, routes: Record<string, { status?: number; body: unknown }>) {
  const sent: { line: string; body: unknown }[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const line = `${init?.method ?? 'GET'} ${String(input).replace(/^\/api/, '')}`;
    sent.push({ line, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const answer = line === 'GET /auth/session' ? { body: { user } } : (routes[line] ?? { status: 404, body: { error: 'Not found' } });
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  });
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
  return { sent, ...view };
}

/** jsdom cannot move to another page, so this notes where the app wanted to go. */
function watchLeaving() {
  const assign = vi.fn();
  vi.stubGlobal('location', { ...window.location, assign });
  return assign;
}

afterEach(() => vi.unstubAllGlobals());

describe('the list of payments', () => {
  it('shows a hospital what to pay and its receipts, and says it is simulated', async () => {
    const { container } = open('/payments', ward, { 'GET /payments?page=1': { body: overview() } });
    expect(await screen.findByText('1 delivered request, Rs 4,500 in total.')).toBeInTheDocument();
    expect(screen.getByText(/No real money moves, and only test cards work/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'RCT-2026-000012' })).toHaveAttribute('href', '/payments/pay-1');
    const menu = within(screen.getByRole('navigation', { name: 'Main' }));
    expect(menu.getByRole('link', { name: 'Payments' })).toBeInTheDocument();
    await expectNoAxeFaults(container);
  });

  it('sends the request, never an amount, and goes to the payment page', async () => {
    const leaving = watchLeaving();
    const { sent } = open('/payments', ward, {
      'GET /payments?page=1': { body: overview() },
      'POST /payments': { status: 201, body: { paymentId: 'pay-2', checkoutPath: '/fake-pay/pay/ps_1' } },
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Pay for request REQ-2026-000007' }));
    await waitFor(() => expect(leaving).toHaveBeenCalledWith('/fake-pay/pay/ps_1'));
    expect(sent.find((call) => call.line === 'POST /payments')?.body).toEqual({ requestId: 'req-1' });
  });

  it('says what went wrong and lets the hospital try again', async () => {
    open('/payments', ward, {
      'GET /payments?page=1': { body: overview() },
      'POST /payments': { status: 502, body: { error: 'The payment service is not answering. Try again shortly' } },
    });
    const button = await screen.findByRole('button', { name: /Pay for request/ });
    await userEvent.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent('The payment service is not answering');
    expect(button).toBeEnabled();
  });

  it('shows the blood bank which hospital owes what, without a way to pay', async () => {
    const { container } = open('/payments', bank, { 'GET /payments?page=1': { body: overview({ canPay: false }) } });
    expect(await screen.findByText('City General Hospital, Lahore')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Pay/ })).not.toBeInTheDocument();
    await expectNoAxeFaults(container);
  });

  it('says so when there is nothing to pay and nothing paid', async () => {
    const empty = overview({ due: [], dueCount: 0, dueRupees: 0, paidRupees: 0, receipts: { total: 0, page: 1, pageSize: 20, items: [] } });
    open('/payments', ward, { 'GET /payments?page=1': { body: empty } });
    expect(await screen.findByText(/Nothing to pay/)).toBeInTheDocument();
    expect(screen.getByText('No receipts yet.')).toBeInTheDocument();
  });

  it('is not offered to a donor', async () => {
    const { sent } = open('/payments', person('DONOR'), {});
    await screen.findByRole('navigation', { name: 'Main' });
    expect(screen.queryByRole('link', { name: 'Payments' })).not.toBeInTheDocument();
    expect(sent.some((call) => call.line.includes('/payments'))).toBe(false);
  });
});

describe('one payment', () => {
  it('shows a receipt that can be printed and does not pass for a real one', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    const { container } = open('/payments/pay-1', ward, { 'GET /payments/pay-1': { body: payment() } });
    expect(await screen.findByRole('heading', { name: 'Payment received' })).toBeInTheDocument();
    const receipt = screen.getByRole('article', { name: 'Receipt' });
    for (const words of ['RCT-2026-000012', 'Rs 4,500', 'City General Hospital, Lahore', 'Test card ending in 4242']) {
      expect(within(receipt).getByText(words)).toBeInTheDocument();
    }
    expect(receipt).toHaveTextContent('this is not a real receipt');
    await userEvent.click(screen.getByRole('button', { name: 'Print the receipt' }));
    expect(print).toHaveBeenCalled();
    await expectNoAxeFaults(container);
  });

  it('shows a declined card, no receipt, and a way to try again', async () => {
    const declined = payment({ status: 'FAILED', receiptNumber: null, cardLast4: '0002' });
    const { container } = open('/payments/pay-1', ward, { 'GET /payments/pay-1': { body: declined } });
    expect(await screen.findByRole('heading', { name: 'Card declined' })).toBeInTheDocument();
    expect(screen.getByText(/ending in 0002 was declined, so nothing was paid/)).toBeInTheDocument();
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pay Rs 4,500' })).toBeInTheDocument();
    await expectNoAxeFaults(container);
  });

  it('never calls a payment received before the gateway has said so', async () => {
    const waiting = payment({ status: 'PENDING', receiptNumber: null, cardLast4: null, settledAt: null });
    const { sent } = open('/payments/pay-1', ward, { 'GET /payments/pay-1': { body: waiting } });
    expect(await screen.findByRole('heading', { name: 'Waiting for the payment' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(sent.filter((call) => call.line === 'GET /payments/pay-1')).toHaveLength(2));
  });

  it("says when a payment is not there, or is another hospital's", async () => {
    open('/payments/pay-9', ward, { 'GET /payments/pay-9': { status: 404, body: { error: 'Payment not found' } } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Payment not found');
  });
});

describe('the fee on a delivered request', () => {
  const request = (over: Partial<RequestDetail>): RequestDetail => ({
    id: 'req-1', number: 'REQ-2026-000007', hospital: 'City General Hospital', hospitalCity: 'Lahore', patientRef: 'MR-1',
    bloodGroup: 'AB-', unitsRequested: 3, unitsApproved: 3, urgency: 'ROUTINE', reason: 'TRAUMA', neededBy: '2026-12-22', status: 'DELIVERED',
    createdAt: '2026-12-22T03:42:00.000Z', ward: null, notes: null, decisionNote: null, requestedBy: 'Hina Ward', events: [], units: [], stock: null,
    can: { approve: false, reject: false, release: false, dispatch: false, cancel: false, deliver: false, pay: true },
    fee: { amountRupees: 4500, paymentId: null }, ...over,
  });

  it('offers to pay it', async () => {
    const { container } = open('/requests/req-1', ward, { 'GET /requests/req-1': { body: request({}) } });
    expect(await screen.findByRole('button', { name: 'Pay Rs 4,500' })).toBeInTheDocument();
    await expectNoAxeFaults(container);
  });

  it('leads to the receipt once it is paid', async () => {
    const paid = request({ fee: { amountRupees: 4500, paymentId: 'pay-1' }, can: { ...request({}).can, pay: false } });
    open('/requests/req-1', ward, { 'GET /requests/req-1': { body: paid } });
    expect(await screen.findByRole('link', { name: 'See the receipt' })).toHaveAttribute('href', '/payments/pay-1');
    expect(screen.queryByRole('button', { name: /^Pay/ })).not.toBeInTheDocument();
  });

  it('is not mentioned before delivery', async () => {
    open('/requests/req-1', ward, { 'GET /requests/req-1': { body: request({ status: 'DISPATCHED', fee: null, can: { ...request({}).can, pay: false } }) } });
    await screen.findByRole('heading', { name: 'Request REQ-2026-000007' });
    expect(screen.queryByText('Processing fee')).not.toBeInTheDocument();
  });
});
