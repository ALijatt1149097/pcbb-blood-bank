# Blood drives, the map and the shortage forecast

Three features that look outward from the blood bank: where the blood is, where more of it will come from, and when it is about to run short. All data is made up for the demonstration.

| Feature | Address | Who can open it |
| --- | --- | --- |
| Map of centres and hospitals | `/map` | Everyone, also without an account |
| Blood drives: list and one drive | `/drives`, `/drives/:id` | Everyone |
| Host a drive, My drives | `/drives/host`, `/drives/mine` | Any signed-in account |
| Manage drives | `/drives/manage` | Blood bank staff, administrator, auditor (read only) |
| Shortage forecast | `/forecast` | Blood bank staff, administrator, lab, auditor |

## 1. Blood drives

A university, a company or a community group hosts a day on which a PCBB team comes to them, and donors take a place in advance.

### The life of a drive

```
PROPOSED ──approve──> APPROVED ──close after the day──> COMPLETED
    │                     │
    ├──decline──> DECLINED│
    └──cancel───> CANCELLED <──cancel──┘
```

1. **Propose.** Any signed-in account fills in the form: organisation, kind, city, place in the building, day, hours, expected donors, an optional mobile number for the day.
2. **Decide.** The blood bank approves (and sets the number of places and the centre that sends the team) or declines with a reason the host sees.
3. **Sign up.** An approved drive is on the public list. A donor takes a place with one press. The server checks the donor's own record for the day of the drive: age 18 to 65 and 84 days since the last donation.
4. **Close.** After the day, staff mark who came and enter the number of bags collected. Anyone still marked "has a place" counts as not having come.

### Rules (all in `app/api/src/lib/drives.ts`)

| Rule | Value |
| --- | --- |
| Earliest day for a drive | 7 days ahead |
| Latest day | 120 days ahead |
| Expected donors | 10 to 500 |
| Hours | between 08:00 and 20:00, at least 2 hours |
| Proposals one account may have waiting | 3 |
| Places one donor may hold | 1 at a time |
| Places at a drive | set by the blood bank on approval, 5 to 500 |

### Who sees what

| | Visitor | Donor | Host | Blood bank |
| --- | --- | --- | --- | --- |
| Approved drives, places left | yes | yes | yes | yes |
| Take a place | no (asked to sign in) | yes | yes, with a donor record | no |
| Proposals not yet approved | no | no | own only | all |
| Names of donors signed up | no | no | no, a count only | yes |
| Host's mobile number | no | no | own | yes |
| Reason for declining | no | no | own | yes |

Someone else's unapproved drive answers 404, the same as a drive that does not exist, so its address tells nobody anything.

## 2. The map

`/map` shows the eight PCBB centres, the hospitals PCBB supplies and the coming drives.

- **The picture is drawn by the app itself.** The site's security policy (`default-src 'self'`) forbids loading anything from another website, and that includes map tiles. The outline of Pakistan is a list of points built into the page (made once from Natural Earth public-domain data by `app/web/scripts/build-pakistan-outline.mjs`). Places sit at the centre of their city. There are no streets.
- **Stock.** A visitor sees a level for each blood group at each centre: enough, low (under 3 bags) or none. Staff see the number of bags. The exact numbers would tell an outsider too much about a small centre, and "enough or not" is all a member of the public can act on.
- **Nearest first.** Choose your city, or press "Use my location". The browser's position is used inside the browser only, to sort the list. It is never sent to the server.
- **Without a map.** Everything on the picture is also in the list under it, so a screen reader or a keyboard reaches all of it. Cities closer than 40 km share one marker with a count.
- Each bag now records the centre that holds it (`BloodUnit.centreId`). A bag without one is at the main centre in Islamabad.

## 3. The shortage forecast

`/forecast` shows, for each blood group, the expected number of usable bags for each of the next 14 days, and names the first day the group is expected to fall under the low mark (5 bags).

### The method, small enough to check by hand

```
start with   the usable bags on the shelf today, each with its expiry date
every day    take away the bags whose last day has passed
             add the bags expected to arrive
             take away the bags expected to be sent, oldest first
```

- **Expected to be sent**: the average per day over the last 28 days, plus the requests hospitals have already made that are still waiting, on the day they are needed.
- **Expected to arrive**: tomorrow, the bags now with the lab (95 in 100 pass). After that the 28-day average of donations, plus the donors signed up for approved drives (8 in 10 come, 95 in 100 of those bags pass).

| Status | Meaning |
| --- | --- |
| None in stock | nothing to send now |
| Low now | under 5 bags now |
| Low within a week | expected under 5 within 7 days |
| Low later | expected under 5 within the 14 days |
| Enough | not expected to run low |

The page also says how many donors of that group may give today, with a link to the donor list, so the warning leads to an action. The dashboard of the blood bank shows a one-line version.

It is an estimate. One accident or one quiet week will prove it wrong. Its job is to give a few days of warning.

### The charts

One small chart per group, worst first, because eight lines in one chart cannot be told apart. Each has a single line, a dashed line for the low mark with its label, and a chip with an icon and words, so nothing depends on colour alone. Pointing at a chart, or the arrow keys when it has focus, reads single days. The same numbers follow as a table.

## Security decisions (for Network Security)

- Public addresses (`/api/map`, `/api/drives/public`, `/api/drives/:id` for a visitor) carry no person: no donor names, no phone numbers, no bag numbers. Tests check this.
- The host's mobile number is encrypted in the database like other phone numbers, and shown to the host and blood bank staff only.
- The server decides what each person may do and sends it as `can` flags. The page only draws buttons for them. Every action is checked again on the server.
- Places are counted inside one database transaction with a lock on the drive, so two donors cannot take the last place.
- Public addresses are rate limited and their answers are kept for 60 seconds, so they cannot be used to load the database.
- Every proposal, decision, sign-up and closing is written to the audit log.

## Tests

| File | Tests | What they cover |
| --- | --- | --- |
| `app/api/src/drives.test.ts` | 28 | rules of the form, who may decide, sign-up and eligibility, the last place, what each role sees |
| `app/api/src/map.test.ts` | 9 | levels for visitors, counts for staff, nothing personal, distance |
| `app/api/src/forecast.test.ts` | 13 | the day-by-day walk with known numbers, expiry, drives, statuses, roles |
| `app/web/src/pages/Outreach.test.tsx` | 13 | the three sets of screens, keyboard reading of charts, accessibility checks |

## Demo data

The seed (version 5) adds five made-up hospitals in other cities, four weeks of delivered requests so the averages have a history, 12 drives in every state with 88 sign-ups, and shares the usable bags over the eight centres.

## Limits, said plainly

- The forecast is for the whole network, not per centre, and uses a plain average: no weekdays, no seasons.
- Positions are city centres. There are no streets and no directions.
- A drive has places, not time slots.
- Nobody is sent an email or SMS, because the system has none yet.
- The country outline follows the Pakistan point of view of Natural Earth.
