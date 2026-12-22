// How the payment gateway signs a message and how PCBB checks it. Both sides
// use this file, so it reads no settings: the shared secret is handed in.
import { createHmac, timingSafeEqual } from 'node:crypto';

/** A signed message is refused when it is older than this, so a copied one is soon worthless. */
export const SIGNATURE_SECONDS = 300;

const mac = (secret: string, seconds: number, body: string): Buffer =>
  createHmac('sha256', secret).update(`${seconds}.${body}`).digest();

/** The value of the x-pay-signature header: when it was signed, and the signature over that time and the body. */
export const signatureFor = (secret: string, body: string, seconds: number = Math.floor(Date.now() / 1000)): string =>
  `t=${seconds},v1=${mac(secret, seconds, body).toString('hex')}`;

/** True when the header was made with our secret, for exactly this body, in the last few minutes. */
export function signatureIsGood(secret: string, body: string, header: string | undefined, now: number = Date.now()): boolean {
  const parts = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(header ?? '');
  if (!parts) return false;
  const seconds = Number(parts[1]);
  if (Math.abs(now / 1000 - seconds) > SIGNATURE_SECONDS) return false;
  // Compared in constant time, so the answer time says nothing about how close a guess was.
  return timingSafeEqual(mac(secret, seconds, body), Buffer.from(parts[2]!, 'hex'));
}
