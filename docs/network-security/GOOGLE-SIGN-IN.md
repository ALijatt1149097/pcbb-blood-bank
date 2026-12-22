# Continue with Google

PCBB has two ways to sign in: a login ID with a password, and "Continue with
Google". This page explains what the Google way does, why it was built the
way it was, how to switch it on, and how it was tested.

It is **off until you switch it on**. Without the two Google values on the
server, the button is not shown and nothing else changes.

## The idea in three sentences

- Google replaces the **password**. It tells PCBB "this person owns this
  Google account". PCBB never sees a Google password.
- Google does **not** replace the **ID check**. A person who is new to PCBB
  still proves who they are with their CNIC card, once, checked with NADRA.
  One CNIC still holds one account.
- A Google account is never attached to an existing PCBB account because the
  email addresses match. The owner proves the PCBB account is theirs with
  its password, once.

## What a person sees

| Who | What happens |
|---|---|
| New to PCBB | Continue with Google, sign in at Google, then "One more step": CNIC, date of birth, card issue date, mobile number. The account is created with no password. A recovery code is shown once. |
| Has a PCBB account already | Continue with Google, then "I already have a PCBB account": login ID and password, once. Or, signed in, My account > Sign in with Google > Connect (asks the current password). |
| Has connected Google before | Continue with Google, sign in at Google, and they are in. |
| Uses the Android app | The button is hidden in the app, because Google does not allow its sign-in page inside an app's built-in browser. The app can sign in with the phone's own Google account instead (see "For the Android app"). |

A person who signs in with Google only can add a password later in My
account, using the recovery code. If they lose the Google account, the
recovery code and their CNIC card details get them back in through "Forgot
password", exactly as for everyone else.

## How it works (OpenID Connect, authorization code flow with PKCE)

```
Browser                     PCBB API                         Google
   | click "Continue with Google"                               |
   |--- GET /api/auth/google/start -->|                         |
   |<-- redirect + short cookie ------|                         |
   |--------------- sign in on Google's own page -------------->|
   |<-------------- back with a one-time code + state ----------|
   |--- GET /api/auth/google/callback?code&state -->|           |
   |                                  |--- code + client secret + PKCE verifier -->|
   |                                  |<-- ID token (signed statement) ------------|
   |                                  | check the statement     |
   |<-- signed in, or "One more step" |                         |
```

The page loads **nothing from Google**: the button is a plain link to our
own server. So the site's content security policy stays `default-src 'self'`.

## The protections, and what each one stops

| Protection | Where | What it stops |
|---|---|---|
| `state`, tied to a cookie in this browser | `routes/google.ts` | An attacker's link that finishes *their* sign-in in the victim's browser (login CSRF). |
| PKCE (`code_challenge`, S256) | `lib/google.ts` | A stolen one-time code: it is useless without the verifier, which never leaves the server except to Google. |
| `nonce` inside the ID token | `lib/google.ts` | Replaying a statement made for another sign-in attempt. |
| Client secret, sent server to server only | `lib/google.ts` | Somebody else swapping codes in PCBB's name. It never passes through the browser. |
| Signature checked against Google's published keys, RS256 only | `lib/google.ts` | Forged statements, unsigned ones (`alg: none`), and the "sign with the public key" trick. |
| Issuer, audience, issue time (10 minutes) and expiry | `lib/google.ts` | A statement from someone who is not Google, written for another website, or old. |
| `email_verified` must be true | `lib/google.ts` | Google accounts with an unconfirmed address. |
| Accounts are matched by Google's account number (`sub`), never by email | `routes/google.ts` | Taking over an account by owning a look-alike or reused email address. |
| No automatic connection by email; password asked once | `routes/google.ts` | "Pre-hijacking": someone registers with your email first and waits for you to arrive through Google. |
| Connect and disconnect ask the current password | `routes/google.ts` | A session left open on a shared computer being used to add a second key. |
| The two helper cookies are signed with their own key, HttpOnly, 10 and 15 minutes, limited to `/api/auth/google` | `routes/google.ts` | Mixing them up with a login cookie, reading them from page scripts, reusing them later. |
| Only `openid email` is asked of Google | `lib/google.ts` | Collecting more personal data than needed. Names come from NADRA, not Google. |
| After sign-in, only an address inside the app is opened | `routes/google.ts` | Being bounced to another website (open redirect). |
| Limits per internet address on every step | `routes/google.ts` | Hammering. The per-CNIC limit on ID checks applies too. |
| Every outcome is written to the audit log, without email addresses or tokens | `routes/google.ts` | Not knowing what happened. Actions: `LOGIN` (with Google), `GOOGLE_SIGN_IN_FAILED`, `GOOGLE_CONNECTED`, `GOOGLE_DISCONNECTED`, `PASSWORD_ADDED`. |

### The live server still has no internet access

On the live server the API container cannot open connections to the
internet. Google sign-in needs two addresses at Google, so the web container
(Nginx) got a second, private door on port 8081 that leads to those two and
nowhere else:

- `POST /google/token` goes to `https://oauth2.googleapis.com/token`
- `GET /google/certs` goes to `https://www.googleapis.com/oauth2/v3/certs`

Nginx checks Google's certificate. The port is not published and Caddy never
forwards to it. GitHub Actions checks all of this on every change: the API
reaches Google's keys through the door, the door leads nowhere else, the API
reaches nothing without it, and the door is closed from outside.

## Switching it on (about 15 minutes, free)

You need a Google account. Google's screens change now and then; the names
below are from December 2026.

**Part 1: at Google**

1. Open <https://console.cloud.google.com/> and sign in. Accept the terms if asked.
2. At the top, open the project list and choose **New project**. Name it `PCBB`. Create it and make sure it is selected.
3. Open <https://console.cloud.google.com/auth/overview> (Google Auth Platform) and press **Get started**.
   - App name: `Pakistan Central Blood Bank (demo)`
   - User support email: your own
   - Audience: **External**
   - Contact email: your own. Agree and create.
4. Open **Audience**. While the status is **Testing**, add under **Test users** every Gmail address that should be able to sign in (yours, your teacher's). To let anyone sign in, press **Publish app** instead. PCBB asks only for the email address, which needs no review by Google.
5. Open **Clients**, press **Create client**.
   - Application type: **Web application**
   - Name: `PCBB website`
   - Authorized redirect URIs, **Add URI**: your site address followed by `/api/auth/google/callback`, for example
     `https://13-238-138-219.sslip.io/api/auth/google/callback`
   - Leave "Authorized JavaScript origins" empty. Create.
6. Google now shows the **Client ID** and the **Client secret**. Copy both now: the secret is shown in full only this once.

**Part 2: on AWS**

In AWS CloudShell (region Sydney), paste these two lines with your own values:

```
aws ssm put-parameter --name /pcbb/prod/GOOGLE_CLIENT_ID --type SecureString --overwrite --value 'PASTE-CLIENT-ID'
aws ssm put-parameter --name /pcbb/prod/GOOGLE_CLIENT_SECRET --type SecureString --overwrite --value 'PASTE-CLIENT-SECRET'
```

Then run the deploy again: GitHub > Actions > Deploy > Run workflow. The end
of the deploy log says `Google sign-in: ON` and prints the redirect address
it expects. The button now shows on the sign-in page.

To switch it off again, save the word `off` in both parameters and deploy.

**On your own computer**: put the two values in `.env` and register
`http://localhost:8080/api/auth/google/callback` as a redirect URI.

### Things that go wrong

| What you see | Why | Fix |
|---|---|---|
| Google page: `redirect_uri_mismatch` | The address at Google is not exactly the site's address. | Copy it from the deploy log. It changes whenever the server is re-created (new sslip.io address): add the new one at Google. |
| Google page: "Access blocked" | The app is in Testing and this Gmail is not a test user. | Add the test user, or publish the app. |
| Back on PCBB: "did not work this time" | Usually a wrong client secret. | Save the secret again, deploy. The audit log line `GOOGLE_SIGN_IN_FAILED` says why. |
| No button | The server has no client ID and secret, or you are inside the Android app. | Part 2 above. |

Google deletes a client that nobody used for six months, and changes at
Google can take a few minutes to work.

## For the Android app

- `POST /api/auth/google/app/start` answers `{ clientId, nonce }` and sets a short cookie.
- `POST /api/auth/google/app/finish` takes `{ "idToken": "..." }` from the phone's Google sign-in. It answers `{ status: "signed_in", user }` or `{ status: "new_here", continueAt: "/register/google" }`.

The ID token is checked exactly like the browser's.

## Tests

| What | Where | How many |
|---|---|---|
| The flow, every check on Google's answer, connect, disconnect, first password, the app routes, limits | `app/api/src/google.test.ts` | 68 |
| Everything says "off" when not configured | `app/api/src/google-off.test.ts` | 7 |
| The button, the one more step page, My account (with accessibility checks) | `app/web/src/pages/GoogleSignIn.test.tsx` | 34 |
| On or off, and the return address is this site | `infra/prod/smoke-test.sh` | 3 to 5 checks |
| The private door to Google, with the real Google | `.github/workflows/ci.yml` | 5 checks |

In the API tests Google is a stand-in that signs with its own key, so the
real verification code runs. The tests include 15 kinds of wrong statement
(wrong signer, unknown key, unsigned, HS256 trick, wrong audience, wrong
issuer, wrong nonce, expired, too old, and so on); each is refused.

## Limits, said plainly

- It was tested against a stand-in Google and in a real browser on a test
  machine, not yet against the real Google with real credentials. That
  happens when the two values are added.
- A person who signs in with Google only and loses both the Google account
  and the recovery code needs a one-time code from blood bank staff.
- If someone else already uses your Gmail address as their PCBB login ID,
  you cannot create an account with that Google account until they change it.
- The sslip.io address changes when the server is re-created, and the
  redirect address at Google has to be updated by hand each time. A real
  domain name would end that.
- Staff accounts may connect Google too (with their password). A stricter
  policy would allow it for donors only.
