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

// The address people type to reach the site, for example
// https://pcbb.example.com. Google sends people back to this address after
// they sign in there, so it has to be the real one.
const webOrigin = (process.env.WEB_ORIGIN ?? 'http://localhost:5173').replace(/\/+$/, '');

// "Continue with Google" is optional. It is switched on by giving the API
// the two values Google hands out when the site is registered with it (see
// docs/network-security/GOOGLE-SIGN-IN.md). Without them the site works as
// before and the Google button is not shown.
//
// Half a setting does not stop the server: a missing value in an optional
// feature must not take the whole site down. It is reported and left off.
function googleSettings() {
  const clientId = (process.env.GOOGLE_CLIENT_ID ?? '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET ?? '').trim();
  if (!clientId && !clientSecret) return null;
  if (!clientId || !clientSecret) {
    console.warn('Google sign-in is OFF: set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither.');
    return null;
  }
  return {
    clientId,
    clientSecret,
    // Where Google sends the person back to. This exact address must be
    // listed for the client ID in the Google console.
    redirectUri: `${webOrigin}/api/auth/google/callback`,
    // Google's own addresses. They are settings only because the live server
    // has no internet access of its own: there, these two requests leave
    // through a narrow door in the web container (see app/web/nginx.conf).
    tokenUrl: process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token',
    certsUrl: process.env.GOOGLE_CERTS_URL || 'https://www.googleapis.com/oauth2/v3/certs',
  };
}

// How a person proves who they are when they create their own account.
//   nadra  the CNIC, date of birth and card issue date must match a record
//          at the ID service. A person the service does not know is refused.
//   open   no question is put to the ID service. The person types their
//          name, gender and city as well, and the account is created from
//          what they typed. One CNIC still holds one account. The account
//          is marked "not verified".
// The owner chose `open` for the live demo site, so that anyone can try it
// with their own card. The stricter way stays in the code and is one
// setting away (SIGNUP_ID_CHECK=nadra).
const idCheck: 'nadra' | 'open' = process.env.SIGNUP_ID_CHECK === 'open' ? 'open' : 'nadra';

export const config = {
  port: Number(process.env.PORT ?? 4000),
  isProduction: process.env.NODE_ENV === 'production',
  trustProxyHops,
  jwtSecret,
  nadraUrl: required('NADRA_URL'),
  nadraApiKey: required('NADRA_API_KEY'),
  // The simulated payment gateway (src/gateway). `apiKey` proves to the
  // gateway that PCBB is calling. `webhookSecret` proves to PCBB that a
  // message about a payment really comes from the gateway.
  pay: {
    url: required('PAY_URL'),
    apiKey: required('PAY_API_KEY'),
    webhookSecret: required('PAY_WEBHOOK_SECRET'),
  },
  webOrigin,
  idCheck,
  google: googleSettings(),
  // Which version of the code is running: the id of the commit the image was
  // built from. The deploy sets it. The admin control panel shows it.
  version: /^[0-9a-f]{7,40}$/.test(process.env.APP_VERSION ?? '') ? process.env.APP_VERSION! : null,
};
