# Donor rides and thank-you gifts

Two things that make giving blood easier and nicer: **a free ride** to the donation centre and back home, and **a small gift** from a fruit shop after donating.

This guide explains what was built, the rules behind it, and how each rule is checked. It is written for the Software Engineering course, with the Network Security points marked where they come up.

> **Everything outside PCBB is simulated.** The ride companies and the fruit shops are made up inside the app, the same way the NADRA service is. No real ride is booked, no driver is sent, no shop gives anything out, and PCBB has no agreement with Bykea or inDrive. The screens say so wherever a company name appears.

- [The journey of one ride](#the-journey-of-one-ride)
- [The journey of one gift](#the-journey-of-one-gift)
- [The rules, and where each one lives](#the-rules-and-where-each-one-lives)
- [Who may do what](#who-may-do-what)
- [The simulated ride partner](#the-simulated-ride-partner)
- [The data model](#the-data-model)
- [The API](#the-api)
- [Security decisions](#security-decisions)
- [How it was tested](#how-it-was-tested)
- [The demo data](#the-demo-data)
- [What is not built](#what-is-not-built)

## The journey of one ride

A donor opens **Rides**, chooses a motorbike or a car, ticks one box and presses **Book this ride**. From then on the ride's page keeps itself up to date.

```mermaid
stateDiagram-v2
    [*] --> BOOKED: donor or staff book
    BOOKED --> DRIVER_ASSIGNED: a driver is found
    DRIVER_ASSIGNED --> ARRIVED: driver at the pickup point
    ARRIVED --> ON_TRIP: donor is on board
    ON_TRIP --> COMPLETED: reached the centre, or home
    BOOKED --> CANCELLED: called off
    DRIVER_ASSIGNED --> CANCELLED: called off
    ARRIVED --> CANCELLED: called off
    COMPLETED --> [*]
    CANCELLED --> [*]
```

| State | On screen | Meaning |
| --- | --- | --- |
| `BOOKED` | Booked | The ride exists. For a ride booked ahead it waits here until shortly before the pickup time |
| `DRIVER_ASSIGNED` | Driver on the way | A driver, a vehicle and a number plate are shown |
| `ARRIVED` | Driver waiting | The driver is at the door (or at the entrance of the centre) |
| `ON_TRIP` | On the trip | Too late to cancel |
| `COMPLETED` | Finished | A finished ride to the centre opens the ride home |
| `CANCELLED` | Cancelled | Nothing is charged |

A ride has a direction: `TO_CENTRE` or `HOME`. Each stage is also kept as a row in `RideEvent` with its time, so the page can show when each step happened.

## The journey of one gift

When staff record a donation, a gift is created **in the same database step**. The donor finds it under **Gifts** as a ticket with a hidden code. At a partner shop the donor shows the code, the shop checks it, hands over the fruit basket and presses **Gift handed over**. The code then stops working.

| State | On screen | Meaning |
| --- | --- | --- |
| `READY` | Ready to collect | Issued and not yet out of date |
| `COLLECTED` | Collected | A shop marked it as handed over |
| `EXPIRED` | Expired | 30 days passed. Worked out from the date, no nightly job |

The gift is a "Fresh fruit basket" worth Rs 500. A donor without an online account cannot open the Gifts page, so staff are shown the code once, straight after recording the donation, to write on the thank-you card.

## The rules, and where each one lives

Ride rules are in `app/api/src/lib/rides.ts`, gift rules in `app/api/src/lib/gifts.ts`. The same function (`rideOptions`) decides what the booking screen offers and what the API accepts, so the two can never disagree.

| Rule | Why |
| --- | --- |
| A ride to a centre is only for a day on which the donor may donate (age 18 to 65, 84 days since the last donation) | The ride exists to give blood |
| Up to 14 days ahead, never in the past | Keeps bookings meaningful |
| One ride under way per donor | A person can only sit in one vehicle |
| Rides stay inside the donor's city, to that city's PCBB centre | There is one centre in each of 8 cities (`lib/centres.ts`) |
| The ride home opens after arriving by ride (for 12 hours) or on the day a donation is recorded, and can be taken once | No free taxi without a visit |
| After 2 finished rides to a centre with no donation recorded, no further ride | Stops the free ride being used as a taxi |
| A ride can be cancelled until the trip starts | After that the driver has done the work |
| Booking needs a tick: share first name, mobile number and address with the ride company | Consent before any personal data leaves PCBB |
| Fares: motorbike Rs 70 + Rs 22 per km, car Rs 160 + Rs 48 per km, rounded to Rs 10. PCBB pays, the donor pays Rs 0 | Made-up prices for the demo |
| One gift per donation, only for a donation dated within the last 7 days | Entering old paper records should not hand out gifts |
| A gift is valid for 30 days and its code works once | Like a real voucher |
| Only a partner shop account can use a code. Not staff, not even the admin | Staff issue gifts, so they must not be able to cash them |

## Who may do what

There is a new, seventh role: **Partner shop** (`PARTNER_SHOP`). It sees one screen, the gift till.

| | Donor | Bank staff, admin | Auditor | Partner shop | Lab, hospital |
| --- | --- | --- | --- | --- | --- |
| Book a ride | Own | For any donor | No | No | No |
| See rides | Own | All | All, without addresses | No | No |
| Cancel a ride | Own | Any | No | No | No |
| See gifts | Own, with the code | All, never a code | All, never a code | No | No |
| Check and use a gift code | No | No | No | Yes | No |

A donor always means themselves: if a request names another donor, the name is ignored. Someone else's ride answers "not found" (404), not "forbidden", so nobody learns which ride numbers exist.

## The simulated ride partner

`app/api/src/lib/ridePartner.ts` plays the part of the ride company. It is ordinary code inside the API, not a separate service, so the deployment needs no new container and no new secret.

- **Quote.** The distance is made up from the address and the centre (always the same for the same trip, between 2 and 16 km). The fare follows from the distance.
- **Book.** Returns a booking number such as `BYK-7Q2M9XD4PT`.
- **Track.** Works out the stage from the booking number and the clock. Time is sped up so that a whole ride plays in about 1 to 2 minutes and can be shown in a demo.

PCBB does not wait for the partner to call back. Each time someone looks at a ride, the API asks the simulator "where is it now?" and stores any new stage (`syncRide`). A real partner would be connected by replacing these three functions.

To change the company names, edit `RIDE_PARTNERS` in that file. The names appear nowhere else.

## The data model

Additions only. No existing table lost a column.

- `Ride`: donor, who booked it, direction, centre, the encrypted address, partner, booking number, pickup time, distance, fare, when consent was given, status, driver details.
- `RideEvent`: one row per stage reached, with its time.
- `PartnerShop`: name, city, area, address.
- `GiftVoucher`: donor, the donation it belongs to (one gift per donation), the code as a fingerprint and as ciphertext, expiry date, status, and which shop and account handed it over.
- `User` gained an optional link to a shop, and the role list gained `PARTNER_SHOP`.

## The API

| Call | Who | What |
| --- | --- | --- |
| `GET /api/rides/options` | Donor, staff | Which rides can be booked now, and why not |
| `POST /api/rides/quote` | Donor, staff | Price and time for each kind of ride |
| `POST /api/rides` | Donor, staff | Book |
| `GET /api/rides`, `GET /api/rides/:id` | Donor (own), staff, auditor | List, and one ride with its progress |
| `POST /api/rides/:id/cancel` | Donor (own), staff | Cancel |
| `GET /api/rides/summary` | Staff, auditor | On the road now, finished and spent this month |
| `GET /api/gifts`, `GET /api/gifts/summary` | Donor (own), staff, auditor | Gifts and counts |
| `GET /api/gifts/till` | Partner shop | The shop's own till |
| `POST /api/gifts/check` | Partner shop | Is this code good? Changes nothing |
| `POST /api/gifts/redeem` | Partner shop | Use the code up |

## Security decisions

These are the points for the Network Security report.

1. **Data minimisation.** The ride company is told three things: first name, mobile number and one address. Never the CNIC, blood group or anything about health. The ride's page lists exactly what was shared.
2. **Consent is enforced by the server.** The API refuses a booking unless `shareConsent` is exactly `true`, and stores the time consent was given.
3. **The address is encrypted** in the database (AES-256-GCM, like the other personal details) and never written to the audit log. The auditor sees rides without addresses.
4. **A gift code is treated like a password.** It is 12 random characters from an alphabet without look-alikes (about 59 bits). The database holds only a keyed fingerprint for looking it up, plus an encrypted copy so the owner can see it again. Staff lists never contain a code, and the audit log records when a donor's codes were shown.
5. **Guessing codes is limited twice.** At most 40 tries per 15 minutes from one address, and a shop account is locked out of the till for 15 minutes after 10 wrong codes. Every wrong code is in the audit log.
6. **Separation of duties.** Staff issue gifts but cannot use them. Shops use them but cannot issue them, and learn nothing about the donor: a code is all they see.
7. **A code works once, even when two tills press at the same moment.** The update only succeeds while the gift is still unused.
8. **One ride at a time, even for two bookings sent together.** The donor's row is locked while the booking is checked and saved.
9. **Least privilege for the new role.** A partner shop is refused every other part of the API (donors, stock, requests, rides, the gift list).

## How it was tested

| Where | Tests | What they cover |
| --- | --- | --- |
| `app/api/src/rides.test.ts` | 31 | The simulator, booking, each rule above, the two-at-once booking, cancelling, the ride home, who sees what |
| `app/api/src/gifts.test.ts` | 19 | Issuing with a donation, codes never leaking to staff, check and redeem, used and expired codes, the lockout, who may do what |
| `app/web/src/pages/Care.test.tsx` | 51 | Every screen as a donor, staff, auditor and shop see it, what each form sends, and machine accessibility checks |
| `infra/prod/smoke-test.sh` | 13 more checks | On a running system: rides and gifts need a login, each role gets only its part, staff are never sent a code |

In total the project now has 176 API tests and 135 web tests. They run on every pull request.

Each screen was also opened in a real browser at desktop and phone widths. That found one real fault, since fixed and covered by a test: a ride that finished while nobody was watching still counted as "under way" and blocked the ride home.

## The demo data

The seed adds 16 made-up fruit shops (two per city), two shop logins, a gift for each donation of the last 45 days and rides for some of them. `DEMO_DATA_VERSION` is raised to 4 so that the live server loads them on the next deploy.

| Login | Role |
| --- | --- |
| `shop@pcbb.test` | Green Basket Fruits, Karachi |
| `shop2@pcbb.test` | Orchard Lane Fruit Shop, Lahore |

The password is the same demo password as the other demo logins.

## What is not built

- A real connection to a ride company. No public interface for booking exists for Bykea or inDrive, so a real one would need a business agreement.
- A ride booked by the person who asked for blood, pickup from the donor's phone location, and a live map. These come next, on top of the public blood requests.
- Payment. Fares are numbers on the screen. Nothing is charged to anyone.
- Messages by SMS or email when the driver arrives.
- Opening hours of the centres. A ride can be booked for any hour.
- A choice of gifts, or bigger gifts for regular donors.
