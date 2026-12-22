// Reads settings from environment variables once, and stops the server early
// with a clear message if something important is missing.
import './lib/keys.js'; // the data protection keys are checked there

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}. See .env.example.`);
  return value;
}

const jwtSecret = required('JWT_SECRET');
if (jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters long.');

// How many reverse proxies stand between the visitor and this server.
// Express uses it to pick the visitor's real address out of the
// X-Forwarded-For header, which the login limiter and the audit log rely on.
//   1 = only Nginx in front (docker compose on a laptop)
//   2 = Caddy (HTTPS) in front of Nginx (the cloud deployment)
// Too low and every visitor looks like the proxy; too high and a visitor
// could fake their address. So it is a setting, not a guess.
const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 1);
if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0 || trustProxyHops > 5) {
  throw new Error('TRUST_PROXY_HOPS must be a whole number from 0 to 5.');
}

export const config = {
  port: Number(process.env.PORT ?? 4000),
  isProduction: process.env.NODE_ENV === 'production',
  trustProxyHops,
  jwtSecret,
  nadraUrl: required('NADRA_URL'),
  nadraApiKey: required('NADRA_API_KEY'),
  webOrigin: process.env.WEB_ORIGIN ?? 'http://localhost:5173',
  // Which version of the code is running: the id of the commit the image was
  // built from. The deploy sets it. The admin control panel shows it.
  version: /^[0-9a-f]{7,40}$/.test(process.env.APP_VERSION ?? '') ? process.env.APP_VERSION! : null,
};
