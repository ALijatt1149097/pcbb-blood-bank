# Appointments, the donor card, and levels and badges

Three features that belong together, because they follow one visit:

1. A donor **books a visit**: a centre, a day and a half-hour time.
2. At the centre the donor shows a **digital card with a QR code**, and the staff scan it to find the record and check the donor in.
3. After the donation the donor earns **points, a level, badges and a certificate**.

This guide explains what was built, the rules behind it, and how each rule is checked. It is written for the Software Engineering course. The Network Security and HCI points are marked where they come up.

- [The journey of one visit](#the-journey-of-one-visit)
- [The rules, and where each one lives](#the-rules-and-where-each-one-lives)
- [The donor card and its QR code](#the-donor-card-and-its-qr-code)
- [Points, levels and badges](#points-levels-and-badges)
- [Who may do what](#who-may-do-what)
- [The data model](#the-data-model)
- [The API](#the-api)
- [Security decisions](#security-decisions)
- [Design decisions for the screens (HCI)](#design-decisions-for-the-screens-hci)
- [How it was tested](#how-it-was-tested)
- [The demo data](#the-demo-data)
- [What is not built](#what-is-not-built)

## The journey of one visit

```mermaid
stateDiagram-v2
    [*] --> BOOKED: donor books, or staff book for the donor
    BOOKED --> BOOKED: moved to another centre, day or time
    BOOKED --> CANCELLED: cancelled (the chair goes back to others)
    BOOKED --> ARRIVED: checked in at the desk (card scan or by hand)
    ARRIVED --> BOOKED: check-in taken back (wrong person)
    ARRIVED --> DONATED: a donation is recorded that day
    ARRIVED --> DEFERRED: came, but did not give blood
    BOOKED --> DONATED: donation recorded without a check-in
    BOOKED --> MISSED: the day passed
    DONATED --> [*]
    DEFERRED --> [*]
    CANCELLED --> [*]
    MISSED --> [*]
```

Three of these steps happen **by themselves**, without a nightly job. Each time appointments are read, `settleVisits()` looks at the visits of the last days:

- a visit whose donor has a donation on record for that day becomes **DONATED** and is linked to that donation,
- a BOOKED visit whose day has passed becomes **MISSED**,
- an ARRIVED visit whose day has passed becomes **DEFERRED**.

Because of this the screen where staff record a donation did not have to change. Recording the donation is enough: the visit notices. A donation that staff enter a few days late (up to 7) still corrects a visit that was already marked missed.

## The rules, and where each one lives

All numbers are constants at the top of `app/api/src/lib/appointments.ts`.

| Rule | Value | Why |
| --- | --- | --- |
| Opening hours | Monday to Saturday, 9:00 to 17:00, closed Sunday | One timetable for all eight centres keeps the first version simple |
| Friday break | no visits 12:30 to 14:00 | Friday prayer |
| Length of a visit | 30 minutes | Registration, a short health check, about ten minutes of giving, a rest |
| Chairs per time | 4 | A centre can take four donors at once |
| How far ahead | 28 days | Far enough to plan, near enough to remember |
| Notice | a donor books at least 60 minutes ahead; staff until the time is over | The centre knows who is coming; a walk-in can still be entered |
| One open visit | a donor has at most one visit ahead of them | Nobody holds several chairs |
| When a donor may book | from the first day they may give blood again (age 18 to 65, 84 days since the last donation) | The calendar shows earlier days as "Too soon" |
| Missed visits | 3 missed in 90 days pauses online booking | Staff can still book for that donor |

Two rules are enforced **by the database itself**, so they hold even when two people press "Book" in the same instant:

- **No overbooking.** Each visit holds a `place` (chair 1 to 4). The table has a unique rule on centre + day + time + place, so the same chair cannot be given twice. When two bookings race for the last chair, one is saved and the other is told "that time has just been taken".
- **One open visit per donor.** The column `openFor` holds the donor's id while the visit is ahead of them and is emptied afterwards. It is unique.

State changes are written as "change it only if it is still in the state I saw". If someone else was faster, the answer is "409: this changed meanwhile", never a silent overwrite.

The centres are a fixed list in `app/api/src/lib/centres.ts` (Karachi, Lahore, Islamabad, Rawalpindi, Faisalabad, Multan, Peshawar, Quetta). The ride feature uses the same file.

## The donor card and its QR code

Every donor with an account has a card under **My card**. It is made the first time they open it.

The text inside the QR code looks like this:

```
PCBB1.6670390C1A2B3C4D5E6F7A8B.9F8E7D6C5B4A39281706F5E4
  |            |                          |
version   card number (random)     signature of the card number
```

- The **card number** is 24 random characters. It says nothing about the person.
- The **signature** is made from the card number with a secret key that only the server has (HMAC-SHA256, the same key that already protects CNIC look-ups). Without that key nobody can make a code the desk accepts.
- **No personal data is in the code.** Not the name, not the CNIC, not the blood group. Someone who photographs the card or scans it with their own phone gets a meaningless line of letters.

At the desk (**Desk** in the staff menu) the code is read with the camera of the laptop, tablet or phone, or by a handheld scanner that types it into a box. The server checks the signature, finds the card, and answers with the donor's record (CNIC masked) and their visit of that day. One press checks the donor in, and the visit remembers that the card was shown.

The QR code is drawn and read **inside the browser**. Two small libraries are part of the app (`qrcode-generator` to draw, `jsQR` to read), so nothing is fetched from another website, and the camera picture never leaves the device.

A donor who lost their phone or shared a screenshot presses **Get a new card**. The old code stops working at once, and the desk says "this card was replaced" instead of "unknown card".

## Points, levels and badges

Nothing about rewards is stored. Points, the level and every badge are **worked out from the donation and visit records** each time they are shown (`app/api/src/lib/rewards.ts`). So they can never disagree with the records, and a corrected record corrects the points.

| Earned by | Points |
| --- | --- |
| Each donation | 100 |
| Booking the visit ahead and giving blood that day | 20 more |

| Level | Points |
| --- | --- |
| New donor | 0 |
| Bronze donor | 100 |
| Silver donor | 300 |
| Gold donor | 600 |
| Platinum donor | 1,200 |
| Diamond donor | 2,500 |

Badges: First donation, Three, Five and Ten donations, On time (kept a booked visit), Card carrier (checked in with the card), Year-round donor (three donations within twelve months), and Rare group (shown only to Rh-negative donors, after their first donation). From the first donation on there is a **certificate of appreciation** to print.

**A safety rule shaped this screen.** A blood bank must never push people to give blood more often than is safe. So there is no streak to lose, no countdown, nothing that expires, and no ranking of one donor against another. The screen says so: "Points never run out. Give blood when the 12 weeks have passed and you feel well, not sooner." A test fails if words like "streak" or "rank" appear on it.

The thank-you gifts and invite points of the other features can add to these points later. The function `rewardsFor()` is the one place to do that.

## Who may do what

| | Donor | Blood bank staff, admin | Auditor | Lab, hospital |
| --- | --- | --- | --- | --- |
| See free places, book, move, cancel | own visits | for any donor | no | no |
| See a centre's list for a day | no | yes | read only | no |
| Check in, undo, "did not give" | no | yes | no | no |
| Own card, replace it | yes | no | no | no |
| Scan a card | no | yes | no | no |
| Own points, badges, certificate | yes | no | no | no |

Every check is made on the server. The menu only hides what a role cannot use. A donor who asks for someone else's visit gets "404 not found", the same answer as for a visit that does not exist, so the answer does not reveal which numbers exist.

## The data model

Two new tables, both additions (nothing existing was changed):

- **Appointment**: donor, centre, day, time, `place`, `openFor`, status, who booked, when and how the donor was checked in (`CARD` or `MANUAL`), the linked donation, when and why it closed. The appointment number (`APT-2026-000128`) comes from a counter.
- **DonorCard**: the random card number as its id, the donor, `currentFor` (the donor's id while it is their current card, unique), issued, replaced and last scanned times.

## The API

| Address | Who | What |
| --- | --- | --- |
| `GET /api/appointments/centres` | signed in | the centres |
| `GET /api/appointments/availability?centre=` | signed in | free places for the next 28 days |
| `GET /api/appointments/mine` | donor | next visit, earlier visits, whether booking is possible and from when |
| `GET /api/appointments/for/:donorId` | staff | the same about one donor |
| `POST /api/appointments` | donor, staff | book |
| `POST /api/appointments/:id/move`, `/cancel` | owner, staff | change or cancel |
| `GET /api/appointments?centre=&day=` | staff, auditor | the day's list with counts |
| `POST /api/appointments/:id/arrive`, `/undo-arrive`, `/defer` | staff | the desk steps |
| `GET /api/card`, `POST /api/card/replace` | donor | own card |
| `POST /api/card/scan` | staff | look a scanned card up |
| `GET /api/rewards` | donor | points, level, badges, history |

## Security decisions

For the Network Security report. Each line names the threat and the answer.

| Threat | Answer |
| --- | --- |
| Someone photographs a card to learn who the donor is | The code holds a random number and a signature, no personal data |
| Someone makes up a card code | The signature needs a server-side key. A wrong signature is refused (422) and compared in constant time |
| A stolen or shared card is used later | "Get a new card" kills the old code at once (409 at the desk) |
| A donor's card is scanned without them knowing | The card page shows "Last scanned at a desk" with date and time |
| A curious donor scans other people's cards | Only blood bank staff and admins can look cards up (403 for everyone else) |
| Staff look people up without reason | Every scan, accepted or refused, is written to the audit log. The scanned text itself is never logged |
| Guessing card numbers in bulk | At most 120 look-ups in 15 minutes, and a card number has 96 random bits |
| A script books every chair | One open visit per donor, at most 20 bookings in 15 minutes, and the database refuses a double booking |
| One donor reads another's visits | Ownership is part of every database question, and the answer is 404 |
| The camera is used to spy | It is switched on only by a button, off after a read or on leaving the screen, and the picture stays in the browser |
| Scripts from other websites | None are used. The site's rule `default-src 'self'` stays unchanged, and the QR code works under it |
| Why a donor did not give blood (a health matter) | No reason is stored for "came, did not give" |

The card adds **no new secret**: its signature uses the existing `PII_INDEX_KEY` with its own label, so a card signature can never be confused with a CNIC fingerprint.

## Design decisions for the screens (HCI)

- **Booking is three choices on one screen**: where, which day, what time. A summary beside them fills in as the donor chooses, so the choice can be checked before it is sent.
- **Free places are shown before the choice.** A day or time that cannot be picked is still drawn, greyed with a dashed edge, and says why: Closed, Full, Over, Too soon, Too late. "Sorry, that is full" is then a rare answer.
- **The calendar and times are real radio buttons.** They work with the keyboard and are read out as "Thursday 24 December, 59 free". Colour is never the only sign: every state also has words and an icon.
- **Questions are asked in place.** "Cancel this visit?" and "Replace your card?" open next to the button, with the safe answer as easy to reach as the other.
- **The words are everyday words**: "10:30 am", "Came, did not give", "Gave blood". The 12-hour clock is used because people here use it.
- **The card is made for a waiting room**: large black-on-white code with a white edge, readable on a dim phone, and only details the donor would not mind a stranger seeing. Printing the page prints only the card (or only the certificate).
- **The desk works with what a desk has**: a camera, a handheld scanner, or neither (find the donor by CNIC). No camera and a blocked camera each get their own plain message.
- **"Add to my calendar"** saves a calendar file with a reminder three hours before, made in the browser.
- **Phones**: every screen was checked at 390 pixels wide without sideways scrolling.

## How it was tested

| Check | Result |
| --- | --- |
| API tests (`app/api/src/appointments.test.ts`, `card.test.ts`, `rewards.test.ts`) | 66 new tests. The whole API suite is 219 and passes |
| Web tests (`app/web/src/pages/Visits.test.tsx`) | 45 new tests, including an accessibility check (axe) of each screen. The whole web suite is 148 and passes |
| QR round trip | The code the card draws is read back exactly by the desk's reader, in a test and in a real browser |
| Real browser (Chromium, production build, the site's real security headers) | A donor books, moves, cancels and books again; staff scan the card with a camera fed by a film of the QR code (read in about 0.3 seconds), check in, and are refused a forged and a replaced card |
| Live checks (`infra/prod/smoke-test.sh`) | 9 new checks: login needed, desk list, forged card refused, donor's own visits, card and rewards, donor refused the desk |

Things the tests pin down that are easy to get wrong: two bookings racing for the last chair, the Friday break, the 60-minute notice, a visit healed by a late donation record, a card that belongs to a different donor than the visit, and points that follow a deleted or corrected record.

## The demo data

The seed adds a diary so the screens have something to show: about 80 booked visits over the next two weeks at all eight centres, the donations of the last two weeks as kept visits, and a few missed, cancelled and deferred ones. The demo donor (`donor@pcbb.test`) gets a kept visit that was checked in by card, an upcoming visit, and a card.

It is added once, only to a database with no appointments. Nobody works the desk of a demo, so booked visits of days gone by turn into "Missed" as time passes. That is the rule working, not a fault.

## What is not built

- A printed card for donors who have no account (staff find them by CNIC).
- A public page to check that a certificate is real.
- Reminders by SMS or email (the project sends neither). The calendar file is the reminder.
- Different opening hours per centre, public holidays, and blood drive days.
- Gifts unlocked by level, and a ride booked from an appointment. Both wait for the ride and gift features to be on the main branch, then join here.
- A waiting list for a full day.
