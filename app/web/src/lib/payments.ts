// The simulated processing fee that a hospital pays for delivered blood.
// See app/api/src/routes/payments.ts.

/** PENDING: the payment page is open. CANCELLED: a newer attempt took its place, or the gateway did not answer. */
export type PaymentStatus = 'PENDING' | 'PAID' | 'FAILED' | 'CANCELLED';

export interface Payment {
  id: string;
  status: PaymentStatus;
  amountRupees: number;
  /** For example RCT-2026-000012. Only a payment that arrived has one. */
  receiptNumber: string | null;
  cardLast4: string | null;
  createdAt: string;
  settledAt: string | null;
  startedBy: string;
  request: { id: string; number: string; hospital: string; hospitalCity: string; bloodGroup: string; bags: number };
}

export interface DueFee {
  requestId: string;
  number: string;
  hospital: string;
  hospitalCity: string;
  bloodGroup: string;
  bags: number;
  amountRupees: number;
}

export interface PaymentsOverview {
  feePerBagRupees: number;
  /** Only hospital staff pay. The blood bank and the auditor read. */
  canPay: boolean;
  due: DueFee[];
  dueCount: number;
  dueRupees: number;
  paidRupees: number;
  receipts: { total: number; page: number; pageSize: number; items: Payment[] };
}
