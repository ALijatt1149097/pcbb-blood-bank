# Blood stock and hospital requests

This part of PCBB follows a bag of blood from the donor's arm to a hospital ward. It answers two questions a blood bank is asked all day: **what do we have?** and **who needs it?**

This guide explains what was built, the rules behind it, and how each rule is checked. It is written for the Software Engineering course, with the Network Security points marked where they come up.

- [The journey of one bag](#the-journey-of-one-bag)
- [The journey of one request](#the-journey-of-one-request)
- [The rules, and where each one lives](#the-rules-and-where-each-one-lives)
- [Who may do what](#who-may-do-what)
- [The data model](#the-data-model)
- [The API](#the-api)
- [Security decisions](#security-decisions)
- [How it was tested](#how-it-was-tested)
- [The demo data](#the-demo-data)
- [What is not built](#what-is-not-built)

## The journey of one bag

Every donation that staff record creates one bag of blood in the same step. The bag gets a number (`PCBB-2026-000594`) and an expiry date 35 days after the donation.

```mermaid
stateDiagram-v2
    [*] --> QUARANTINE: donation recorded
    QUARANTINE --> AVAILABLE: lab records five clear tests
    QUARANTINE --> DISCARDED: a test is reactive
    AVAILABLE --> RESERVED: request approved
    RESERVED --> AVAILABLE: approval taken back, or request cancelled
    RESERVED --> ISSUED: sent to the hospital
    QUARANTINE --> DISCARDED: removed (expired, damaged, other)
    AVAILABLE --> DISCARDED: removed (expired, damaged, other)
    ISSUED --> [*]
    DISCARDED --> [*]
```

| State | On screen | Meaning |
| --- | --- | --- |
| `QUARANTINE` | Waiting for tests | Collected. Nobody can use it until the lab has tested it |
| `AVAILABLE` | In stock | Tested clear and on the shelf |
| `RESERVED` | Reserved | Set aside for one approved request |
| `ISSUED` | Sent to hospital | Left the building |
| `DISCARDED` | Removed | Failed a test, expired, damaged, or removed for another reason. This cannot be undone |

**"Expired" is not a state.** A bag is expired when today is after its expiry date. The API works that out from the date each time it is asked, so there is no nightly job that could fail and leave an old bag marked as usable. An expired bag on the shelf is never counted as stock and never reserved. It is shown in red until staff remove it.

**The lab's form has no default answers.** Each of the five tests (HIV, hepatitis B, hepatitis C, syphilis, malaria) must be marked Clear or Reactive by hand. A form that started on "Clear" would let a tired person release an untested bag with one click.

## The journey of one request

A ward asks for blood for one patient. The blood bank decides, packs and sends. The ward confirms that the blood arrived.

```mermaid
stateDiagram-v2
    [*] --> PENDING: hospital sends the request
    PENDING --> APPROVED: blood bank approves, bags are reserved
    PENDING --> REJECTED: blood bank gives a reason
    PENDING --> CANCELLED: hospital cancels
    APPROVED --> PENDING: blood bank takes the approval back
    APPROVED --> CANCELLED: hospital cancels, bags return to stock
    APPROVED --> DISPATCHED: blood bank sends the bags
    DISPATCHED --> DELIVERED: hospital confirms arrival
    REJECTED --> [*]
    CANCELLED --> [*]
    DELIVERED --> [*]
```

A request can only move along these arrows. Each move is one database statement of the form "change the status to X, **but only if it is still Y**". If two people press a button at the same moment, the second one changes nothing and is told that the request has moved on. This is what stops a request from being approved twice or sent after it was cancelled.

Every move is written to the request's history with the time and the person, and the request page shows it as a progress line: Asked, Approved, On its way, Delivered.

## The rules, and where each one lives

All the numbers are in one file, `app/api/src/lib/rules.ts`, so a change is made in one place.

| Rule | Value | Why |
| --- | --- | --- |
| Shelf life of a bag | 35 days | Whole blood in CPDA-1, the usual storage solution |
| "Use first" warning | 7 days or fewer left | Time to send it somewhere it will be used |
| "Running low" | fewer than 5 usable bags of a group | Staff see a shortage before the shelf is empty |
| Bags per request | 1 to 10 | A typing mistake cannot empty the bank |
| "Needed by" date | today up to 30 days ahead | |
| Open requests per patient per hospital | 1 | Stops the same need being counted twice |

How bags are chosen for a request (`app/api/src/lib/requests.ts`):

1. **Oldest first.** The bag closest to its expiry date goes first, so less blood is wasted. Blood banks call this FEFO: first expiring, first out.
2. **The patient's own group first.** Another group is used only when the blood bank worker ticks "use other safe groups", and only groups that are safe for the patient (`app/api/src/lib/compatibility.ts`).
3. **O negative last.** Anyone can receive it, so it is the last to be given to a patient who could have had something else.
4. **In date on the day it is needed.** A bag that expires before the "needed by" date is not chosen.
5. **No bag twice.** A bag is reserved with "set it to reserved, but only if it is still in stock". If another request took it in the same instant, the whole approval is undone and the worker is asked to try again.

When there is not enough of the patient's group, the form says so before the worker decides, and the API refuses to approve more bags than exist.

## Who may do what

The people who ask for blood are never the people who hand it out. This split is called **separation of duties**.

| | Donor | Hospital staff | Blood bank staff | Lab technician | Auditor | Super admin |
| --- | --- | --- | --- | --- | --- | --- |
| See how much blood there is, per group | No | Yes | Yes | Yes | Yes | Yes |
| See single bags | No | No | Yes | Yes | Yes | Yes |
| Record test results | No | No | No | Yes | No | Yes |
| See which test was reactive | No | No | No | Yes | No | Yes |
| Remove a bag from stock | No | No | Yes | No | No | Yes |
| Ask for blood, cancel, confirm delivery | No | Yes, own hospital | No | No | No | No |
| See requests | No | Own hospital only | All | No | All | All |
| Approve, turn down, take back, send | No | No | Yes | No | No | Yes |

The web app hides buttons a person cannot use, but only as a convenience. The API decides. For each request it sends a small list called `can` (may this person approve, cancel, confirm…), and the screen draws exactly those buttons. So the screen and the server can never disagree about what is allowed.

## The data model

Three new tables in `app/api/prisma/schema.prisma`:

| Table | One row is | Notable columns |
| --- | --- | --- |
| `BloodUnit` | One bag | `bagNumber`, `bloodGroup`, `collectedOn`, `expiresOn`, `status`, `screeningEnc` (the test results, encrypted), who tested and who removed it, `requestId` |
| `BloodRequest` | One request for one patient | `hospitalId`, `patientRef`, `bloodGroup`, `unitsRequested`, `unitsApproved`, `urgency`, `reason`, `neededBy`, `status` |
| `RequestEvent` | One step in a request's history | `kind`, `note`, who, when |

A `BloodUnit` belongs to exactly one `Donation`, so every bag can be traced back to its donor and every donor's page shows where each of their bags is now.

**No patient names.** A request holds the hospital's own number for the patient (for example `MR-2026-00478`) and nothing else about them. The blood bank does not need to know who the patient is, so it is not told. This is called data minimisation: the safest personal data is the data you never collect.

## The API

| Request | Who | What it does |
| --- | --- | --- |
| `GET /api/stock/summary` | Staff, hospitals | Usable bags per blood group. Hospitals get the numbers only |
| `GET /api/stock/units?view=available` | Bank, lab, auditor, admin | A list of bags. Views: `available`, `expiring`, `awaiting-tests`, `expired`, `reserved`, `issued`, `discarded`, `all` |
| `GET /api/stock/units/<id>` | Bank, lab, auditor, admin | One bag, its donor and what the lab found |
| `POST /api/stock/units/<id>/test` | Lab, admin | Record the five results and the confirmed blood group |
| `POST /api/stock/units/<id>/discard` | Bank, admin | Remove a bag, with a reason |
| `GET /api/requests` | Hospital (own), bank, auditor, admin | A list of requests, most urgent first |
| `POST /api/requests` | Hospital | Ask for blood for one patient |
| `GET /api/requests/<id>` | Hospital (own), bank, auditor, admin | One request with its bags and history |
| `POST /api/requests/<id>/approve` | Bank, admin | Reserve bags |
| `POST /api/requests/<id>/reject` | Bank, admin | Turn it down, with a reason the hospital reads |
| `POST /api/requests/<id>/release` | Bank, admin | Take an approval back. The bags return to stock |
| `POST /api/requests/<id>/dispatch` | Bank, admin | Record that the bags left |
| `POST /api/requests/<id>/cancel` | Hospital (own) | Cancel before the bags are sent |
| `POST /api/requests/<id>/deliver` | Hospital (own) | Confirm that the bags arrived |

## Security decisions

These are the points to use in the Network Security report.

| Threat | What stops it | Where |
| --- | --- | --- |
| One hospital reads or changes another hospital's requests (broken access control, the first item on the OWASP Top 10) | Every query for a hospital user carries that user's `hospitalId`, taken from the signed-in session and never from what the browser sends. Another hospital's request answers "not found", exactly like a request that does not exist, so it cannot even be confirmed to exist | `visibleTo()` in `routes/requests.ts` |
| A hospital creates a request in another hospital's name | The hospital is taken from the session. A `hospitalId` sent in the form is ignored | `POST /api/requests` |
| A hospital approves its own request, or the bank marks its own delivery as received | Separation of duties: each step belongs to one side, checked on the server | `bankOnly`, `hospitalOnly` |
| A donor's test result leaks (a reactive HIV test is among the most sensitive facts there is) | The list of reactive tests is encrypted in the database with AES-256-GCM, like the CNIC. Only the lab and the administrator are shown it. Everyone else sees "clear" or "not clear". The audit log never names the test | `sealScreening()` in `lib/stock.ts` |
| Somebody looks up test results they have no reason to see | Each time results are shown, an audit line is written: who, which bag, when | `GET /api/stock/units/<id>` |
| An untested or expired bag reaches a patient | Only `AVAILABLE` bags that are in date can be reserved. Sending checks the dates again, because a bag can expire while it waits | `usable()`, `pickUnits()`, `dispatch` |
| Two requests are promised the same bag (a race condition) | Reserving is conditional on the bag still being in stock, inside one transaction | `approve` |
| A script floods the bank with requests | 30 new requests per 15 minutes per address, 10 bags per request, one open request per patient | `createLimiter`, `rules.ts` |
| Nobody can tell afterwards who did what | Every step is in the audit log (`CREATE`, `APPROVE`, `REJECT`, `RELEASE`, `DISPATCH`, `CANCEL`, `DELIVER`, `TEST_RECORDED`, `DISCARD`, `BLOOD_GROUP_CORRECTED`) and in the request's own history | `lib/audit.ts` |

## How it was tested

| Kind | Where | Count |
| --- | --- | --- |
| API tests against a real PostgreSQL | `app/api/src/stock.test.ts` | 34 |
| API tests against a real PostgreSQL | `app/api/src/requests.test.ts` | 29 |
| Screen tests (the screens drawn in a stand-in browser, including an accessibility check of each) | `app/web/src/pages/Supply.test.tsx` | 40 |
| Checks on a running system | `infra/prod/smoke-test.sh` | 10 new |

With the tests that were already there, the project has 126 API tests and 84 web tests. GitHub Actions runs all of them on every pull request.

Some of what the tests prove:

- A hospital that opens, cancels or confirms another hospital's request gets "not found", and nothing changes.
- When two approvals race for the last bag, exactly one wins.
- An expired bag is never counted, never reserved and never sent.
- The lab cannot save until all five results are chosen, and a reactive result removes the bag.
- The blood bank is told that a bag failed, but not which test.
- A request cannot skip a step or go backwards, whoever asks.

**Do the tests really test?** A test that can never fail proves nothing. So four rules were broken on purpose, one at a time, and the tests were run each time: removing the hospital filter (2 tests failed), reserving a bag without checking it is still in stock (1 failed), dropping the "only if it is still in this state" check (3 failed), and choosing the newest bag instead of the oldest (1 failed). Each rule was then put back. This technique is called mutation testing.

**In a real browser.** The whole journey was also clicked through by a script in Chrome: the lab records results, a ward asks for blood, a second hospital tries to open that request and is refused, the blood bank approves, takes the approval back, approves again and sends, and the ward confirms. This found three faults that the other tests had missed, all fixed before release: request pages scrolled sideways on a phone, the stock numbers were missing after an approval was taken back, and the approval form started on a smaller number than the hospital asked for when stock was short, which hid the shortage.

## The demo data

`docker compose run --rm seed` (and every deploy that raises `DEMO_DATA_VERSION` in `infra/prod/deploy.sh`) adds:

- a bag for each sample donation that is still in date,
- 111 more donations so that the shelf looks like a working bank: 96 bags in stock at every age, 6 waiting for tests, 4 expired and still on the shelf, 3 that failed a test, 1 damaged, 1 expired and removed,
- 9 requests from two hospitals, one at each stage, including an emergency for AB negative that asks for more than the bank has of that group,
- a second hospital account, `hospital2@pcbb.test`, to show that hospitals cannot see each other's requests.

The seed only adds. It never changes or deletes a record, and it skips the demo stock on a database that already has requests or stock of its own.

## What is not built

Said plainly, so that nobody reads more into the system than is there:

- **Whole blood only.** A real blood bank splits a donation into red cells, plasma and platelets, each with its own shelf life. PCBB keeps one bag per donation.
- **Compatibility is the simple red cell table.** Real practice adds a cross-match of the patient's and the donor's blood before every transfusion.
- **A reactive test does not block the donor.** The bag is removed, but the donor is not yet marked as someone who should not donate again or who needs to be told.
- **No messages.** Nobody gets an email or SMS when a request changes. People see it when they open the page.
- **No transport details.** "Sent" and "arrived" are two button presses, with no courier, temperature log or signature.
- **The one-request-per-patient rule can be beaten by two people saving in the same instant.** It is a guard against mistakes, not against attack.
