# Simulated payment and receipts

A hospital pays a processing fee for blood that was delivered. **Everything about it is simulated**: no real money moves, and only two published test cards work.

## The rules

- The blood is free. The fee, Rs 1,500 for each bag sent, stands for testing, storing and moving it.
- The fee becomes due only after the hospital has confirmed delivery, so nobody waits for blood because of a bill.
- Only staff of the hospital that asked can pay. The blood bank, the auditor and the super admin can read all payments. Donors, the lab and partner shops see none.
- A request is paid once. A declined card can be tried again.

## How one payment travels

1. The hospital presses **Pay**. The API works out the amount, saves a `PENDING` payment and asks the gateway for a payment page.
2. The browser goes to the gateway's page (`/fake-pay/pay/...`). The test card is typed there. PCBB never receives a card number, only its last four digits.
3. The gateway sends the API a signed message: paid or declined. **Only this message can mark a payment as paid.**
4. The browser returns to `/payments/<id>`, which shows the receipt, or that the card was declined.

| Test card | Result |
|---|---|
| 4242 4242 4242 4242 | Accepted |
| 4000 0000 0000 0002 | Declined |

Use any future expiry date and any 3 digits. Every other number is refused.

## Where it is

| Part | File |
|---|---|
| Fee and receipt numbers | `app/api/src/lib/payments.ts` |
| Paying, the list, and the gateway's message | `app/api/src/routes/payments.ts` |
| Signing and checking messages | `app/api/src/lib/payments-signature.ts` |
| The gateway | `app/api/src/gateway/` |
| Screens | `app/web/src/pages/Payments.tsx`, `PaymentReceipt.tsx`, `app/web/src/components/payments.tsx` |

The gateway is a separate program in a container of its own (`fake-pay`), started from the API's image. It knows none of the API's other secrets, and on the live server it is not on the database's network.

## What could go wrong, and what stops it

| Threat | What stops it |
|---|---|
| Someone sends a made-up "paid" message | Messages are signed (HMAC-SHA256) with a secret only the two programs know. Nginx also closes the address to the outside |
| A real message is copied and sent again later | The time is part of the signature, and a message older than 5 minutes is refused. A repeat within that time changes nothing |
| The browser asks to pay less | The browser sends only which request it is. The server works out the amount, and the message must match it |
| A request is paid twice | A unique rule in the database, and a new attempt closes the old one |
| One hospital looks at another's payments | Every query is limited to the person's own hospital. The answer is "not found" |
| A real card is typed by mistake | It is refused, and never stored, logged or shown again |

## Tests

18 API tests (`app/api/src/payments.test.ts`) run the real gateway against the real API. 13 screen tests (`app/web/src/pages/Payments.test.tsx`) include accessibility checks. The smoke test pays one fee in the throwaway copies on GitHub. On the live site it only reads.

## Known limits

- If the API is down when the gateway reports, the gateway tries three times and then gives up. The payment stays "waiting" and the hospital can pay again. A real gateway would also be asked for the state of open payments.
- The gateway keeps open payment pages in memory. A restart closes them.
- There are no refunds.
