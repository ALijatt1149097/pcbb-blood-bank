// How PCBB asks the SIMULATED payment gateway (src/gateway) for a payment page.
import { config } from '../config.js';

export interface NewSession {
  id: string;
  /** The page on this site where the card is typed. */
  checkoutPath: string;
}

/** Asks the gateway for a payment page. Throws when it does not answer. */
export async function openSession(order: { reference: string; amountRupees: number; description: string }): Promise<NewSession> {
  const response = await fetch(`${config.pay.url}/sessions`, {
    method: 'POST',
    headers: { 'x-api-key': config.pay.apiKey, 'content-type': 'application/json' },
    body: JSON.stringify(order),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`Payment gateway answered with status ${response.status}`);
  return (await response.json()) as NewSession;
}
