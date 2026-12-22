// The processing fee of a hospital request. The payment is SIMULATED: no money moves.
//
// The blood itself is free: it was given, not sold. The fee stands for what a
// blood bank spends on testing, storing and moving a bag. It becomes due only
// after the hospital has confirmed delivery, so nobody waits for blood
// because of a bill.
//
// This file reads no settings, so the demo data script can use it too.
export const FEE_PER_BAG_RUPEES = 1500;

/** What a delivered request costs: the bags that were sent, times the fee. */
export const feeFor = (request: { unitsApproved: number | null }): number => (request.unitsApproved ?? 0) * FEE_PER_BAG_RUPEES;

export const receiptNumberOf = (payment: { serial: number; createdAt: Date }): string =>
  `RCT-${payment.createdAt.getUTCFullYear()}-${String(payment.serial).padStart(6, '0')}`;
