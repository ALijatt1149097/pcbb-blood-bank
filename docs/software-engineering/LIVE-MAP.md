# Live map of a request, and a ride sent to the donor

This part was asked for by Ali on 22 December 2026: the person who asked for blood can book the ride that picks the donor up, from the location read from the donor's own device, and everyone in the request can follow each other on a live map.

It builds on two earlier parts: public appeals (a person asks for blood, donors offer) and donor rides (see [`RIDES-AND-GIFTS.md`](RIDES-AND-GIFTS.md)).

## What it does

On the page of an open appeal, the people who are part of it see a section called **Live map**.

| Who | Sees | Can do |
|---|---|---|
| The person who asked (or the staff of the hospital the appeal was posted for) | The hospital, the PCBB centres in that city, every donor who is sharing, every ride | Share their own location. Send a ride to a donor who allowed it. Cancel a ride |
| A donor whose offer stands | The hospital, the centres, the person who asked, their own ride. Never another donor | Share their own location. Allow or refuse rides. Book their own ride. Cancel their ride |
| Blood bank staff and the admin | Everything above | Look only |
| Everyone else, including the auditor | Nothing. The server answers "not found" | Nothing |

"A donor whose offer stands" means the offer is in the state `OFFERED` and the appeal is open. The moment either changes, the donor is out.

## How a location gets from the phone to the map

1. The person presses **Share my location**. The page shows what will happen and asks them to agree. Nothing has been read or sent yet.
2. After **Agree and share**, the browser itself asks for permission as well.
3. The page reads the position from the device (`navigator.geolocation.watchPosition`) and sends it to `PUT /api/live/appeals/:id/me` about every 5 seconds while moving, and every 20 seconds while standing still.
4. Every open page asks `GET /api/live/appeals/:id` every 4 seconds and redraws.

There is no permanent connection (WebSocket). Asking every few seconds is simpler, works through any proxy, and is fast enough for people who move at walking or driving speed.

## A ride to where the donor is

- The donor ticks "The person who asked may send a ride to where I am". Without the tick, the requester cannot send one.
- The requester then sees the prices of the ride companies for the trip from the donor's position to the hospital, and presses **Send the ride**.
- The server reads the position from its own database, never from what the requester's browser sends. It must be at most 5 minutes old and at most 40 km from the hospital.
- One ride at a time per donor. One completed ride per offer. At most two bookings per offer, so a cancelled ride can be replaced once.
- The driver is drawn on the map: first driving to the donor, then to the hospital.
- These rides do not count towards the rule "two rides to a centre without donating" from part 1, because a donation at a hospital for an appeal is not yet recorded as a PCBB donation.

The ride companies are simulated, exactly as in part 1. No real ride is booked.

## Privacy and security decisions (for Network Security)

A location is among the most private things an app can hold. These are the rules, each with the test that proves it (`app/api/src/live.test.ts`).

| Rule | How it is enforced |
|---|---|
| Consent first | The server refuses a position unless the request carries `consent: true`. The page sends that only after the person pressed "Agree and share" |
| As little as possible | One row per person per appeal, holding the latest position only. No history, no route |
| Encrypted at rest | The position is stored with AES-256-GCM (`lib/pii.ts`), like CNICs and phone numbers. The pickup point of a ride as well |
| Only the people in the request | Access is worked out on every call from the appeal and the offers. A donor never receives another donor's position, name or ride |
| It ends | Deleted when the person stops, when the offer no longer stands, when the appeal ends, and after 30 minutes of silence. Leftovers are never shown, even before they are deleted |
| Stopping always works | `DELETE /api/live/appeals/:id/me` needs no other condition than being signed in |
| Nothing in the log | The audit log records that sharing began and ended, and who booked a ride for whom. Never a position |
| Ids cannot be probed | A stranger gets the same "not found" for a real appeal as for one that does not exist |
| Limits | Reading, sending and booking are each rate limited per internet address |

### The one outside website

The street map is drawn with picture tiles from **OpenStreetMap**. This is the only other website the app ever contacts, and the security policy (CSP) was widened by exactly one entry for it: `img-src https://tile.openstreetmap.org`. Scripts, styles and data still come from PCBB only. The map library (Leaflet) is bundled with the app.

What OpenStreetMap learns: the internet address of the person looking at the map, roughly which area they look at (which tiles), and the address of the PCBB site. It is never sent a position, a name or the page address.

Because of that, the map is not loaded until the person presses **Show the street map**, under a note that says the above. The list "Who is where" works without it.

The header `Permissions-Policy` was added, so only PCBB's own pages can ask for the device's location (and for the camera, which the desk uses to scan a donor card). The microphone and the rest are switched off.

## Usability and accessibility decisions (for HCI)

- Everything the map shows is also in the list "Who is where", in words, with the distance to the hospital and how old each position is. Screen reader users and people who refuse the street map lose nothing.
- A position with no news for 2 minutes is drawn faded and called "last seen", so nobody mistakes an old position for a current one.
- When the browser refuses the location, the message says what to do about it.
- Choices that cost money (a ride) are radio buttons with the price, followed by one clear button. A ride can be cancelled until it sets off.
- The made-up spots of hospitals and centres are labelled as approximate.

## Where the code is

| File | What it holds |
|---|---|
| `app/api/prisma/schema.prisma` | `LivePosition`, and the new fields on `Ride` |
| `app/api/src/lib/live.ts` | The rules: who is in an appeal, forgetting, places, the driver's position |
| `app/api/src/routes/live.ts` | The five calls under `/api/live` |
| `app/api/src/live.test.ts` | 34 tests |
| `app/web/src/components/live/LivePanel.tsx` | The section on the appeal page |
| `app/web/src/components/live/LiveMap.tsx` | The Leaflet map, loaded only when asked for |
| `app/web/src/components/live/LivePanel.test.tsx` | 16 tests |
| `app/web/nginx.conf` | The two headers |

## Limits

- The hospitals and centres are made up, so their spots are a fixed distance from the middle of the city, not a real building.
- A phone stops reporting when the page is closed or the screen locks. A real product would use a phone app for that.
- Cities that are not on PCBB's list have no map places and no rides.
- A donation given for an appeal is still not recorded as a PCBB donation.
