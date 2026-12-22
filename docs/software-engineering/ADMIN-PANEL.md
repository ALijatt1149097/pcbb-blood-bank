# The admin control panel and the activity log

Once PCBB is live, somebody has to look after it: give staff their accounts, take access away when a person leaves, add a hospital, put a notice on the site, and see whether everything is running. This is the part of the app for that. It is for the **super admin** role. The **auditor** gets one piece of it, the activity log, to read.

Everything here is made up, like the rest of PCBB.

## What is in it

Open **Admin** in the menu after signing in as a super admin.

| Screen | Address | What you do there |
| --- | --- | --- |
| Overview | `/admin` | See whether the website, the database and the ID service answer, which version is live, what happened in the last 24 hours, and the latest admin changes |
| Accounts | `/admin/accounts` | Find any account, add a staff account, change a name, role or hospital, reset a password, sign a person out everywhere, turn an account off and on |
| Hospitals | `/admin/hospitals` | Add a hospital, correct its name or city, remove one that nothing uses yet |
| Site settings | `/admin/settings` | Put an announcement at the top of every page, pause and reopen sign-up |
| Activity log | `/activity` | Read who did what, when and from which address. Also open to the auditor |

A new member of staff uses one more page, `/set-password`, which is linked from the sign-in page.

## How a staff account is made

1. The admin enters the person's name, email (their login ID), role and, for hospital staff, the hospital.
2. PCBB shows a **one-time code** such as `AKJ6-SZHS-53UZ`. It is shown once.
3. The admin passes the code on in person or by phone.
4. The person opens **Set your password with a code**, enters their login ID, the code and a password of their own.

The code works once, runs out after 24 hours, and is cancelled after 5 wrong tries. A password reset works the same way: the old password stops working at once, every device is signed out, and a new code is shown.

## Decisions, and why (useful for Network Security)

| Decision | Why |
| --- | --- |
| The admin never sets or sees a password | A password two people know proves nothing about who signed in. The database keeps only a fingerprint of the code, so even a database copy cannot be used to finish somebody's setup |
| Giving, removing or unlocking super admin power asks for the admin's own password again | A signed-in laptop left open, or a stolen session, cannot quietly create a second super admin. Wrong tries are limited to 20 in 15 minutes |
| An admin cannot change their own role, turn themselves off, or reset themselves here | Stops locking yourself out by accident. Your own password is changed in My account, which asks for the current one |
| The last working super admin can never be removed | Checked inside one database transaction with a row lock, so two admins demoting each other at the same moment cannot both succeed. Accounts that have no password yet do not count as working |
| Accounts are turned off, never deleted | The activity log and the records a person made must still point at somebody. Turning off ends every session at once: the very next click is refused |
| Donor accounts can be turned off, but not renamed, re-roled or reset here | A donor's name comes from the ID service and their recovery goes through their CNIC card details. An admin must not be able to take over a donor's identity |
| A hospital can be removed only while it has no accounts and no requests | History is never orphaned |
| The announcement is plain text, 240 characters at most | It is shown to every visitor. Whatever is typed, it cannot run as code in a browser (a test tries) |
| Pausing sign-up is enforced by the server | The page shows a notice, but the API itself answers 403, so skipping the page does not help |
| Every admin action writes a line to the activity log, named `ADMIN_...` | The admin is watched like everybody else. Lines cannot be changed or removed from any screen |
| Role checks are on the server | The menu hides what a role cannot use, but the API refuses it too: 401 without a login, 403 for the wrong role |

## The activity log

Each line has: when, who (or "Not signed in"), what happened in plain words with the code name beside it, details, and the internet address. Filters: part of the system, a search box, from and to day (counted in Pakistan time), and "only what was refused or failed". Passwords, codes and full CNICs are never written to it.

## Settings without a new deploy

Settings live in a small `Setting` table. The API remembers them for 30 seconds so that the public pages do not ask the database on every visit, and forgets them the moment an admin saves. Visitors read them from `GET /api/public/site`.

## The API

| Call | Who | What |
| --- | --- | --- |
| `GET /api/admin/overview` | super admin | Health, counts, last 24 hours |
| `GET, POST /api/admin/users` | super admin | List and create |
| `GET, PATCH /api/admin/users/:id` | super admin | One account, change name, role, hospital |
| `POST /api/admin/users/:id/disable`, `enable`, `sign-out`, `reset-password` | super admin | Access |
| `GET, POST /api/admin/hospitals`, `PATCH, DELETE /api/admin/hospitals/:id` | super admin | Hospitals |
| `GET /api/admin/settings`, `PUT /api/admin/settings/announcement`, `registration` | super admin | Site settings |
| `GET /api/audit` | super admin, auditor | The activity log |
| `GET /api/public/site` | everyone | Announcement and whether sign-up is open |
| `POST /api/auth/set-password` | everyone | Finish an account with a one-time code |

## Tests

- `app/api/src/admin.test.ts`: 56 tests. Among them: every role except super admin is refused, the password confirmation, the one-time code (single use, expiry, five tries), a turned-off account losing its session, and two admins trying to remove each other at the same moment.
- `app/web/src/pages/Admin.test.tsx`: 21 tests of the screens, including machine accessibility checks and the announcement shown as text.
- `infra/prod/smoke-test.sh`: five more checks on the running system.

## Not built

Editing the words of the public pages, a maintenance mode, exporting the log to a file, email for the one-time code (PCBB has no email yet), and showing the last backup or restarting the server from the panel. The last one is on purpose: it would need the app to hold AWS permissions. See [`docs/cloud/OPERATIONS.md`](../cloud/OPERATIONS.md) for where those jobs are done.
