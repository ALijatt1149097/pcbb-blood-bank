# Public appeals for blood donors

A hospital request (see [STOCK-AND-REQUESTS.md](STOCK-AND-REQUESTS.md)) is private: a ward asks the blood bank for bags, and only the two of them see it. Sometimes the shelf is empty, or the patient is in a hospital that PCBB does not supply. Then a family does what families in Pakistan already do: they ask everyone they can reach for a donor.

An **appeal** is that call for donors, put on a public board. Anyone can read it without an account. A donor whose blood suits can offer, and only then do the two sides see each other's phone number. The idea follows sites such as blood.pk, with one large difference: **the public pages never show a person**.

This guide explains what was built, the rules behind it, and how each rule is checked. It is written for the Software Engineering course, with the Network Security and HCI points marked where they come up.

- [Two words: request and appeal](#two-words-request-and-appeal)
- [The journey of one appeal](#the-journey-of-one-appeal)
- [What a stranger can see](#what-a-stranger-can-see)
- [Offers: how two people get each other's number](#offers-how-two-people-get-each-others-number)
- [Direct requests](#direct-requests)
- [The rules, and where each one lives](#the-rules-and-where-each-one-lives)
- [Who may do what](#who-may-do-what)
- [The data model](#the-data-model)
- [The API](#the-api)
- [Security decisions](#security-decisions)
- [Design decisions for the screens](#design-decisions-for-the-screens)
- [How it was tested](#how-it-was-tested)
- [The demo data, and how to try it](#the-demo-data-and-how-to-try-it)
- [What is not built](#what-is-not-built)

## Two words: request and appeal

| | Hospital request | Public appeal |
| --- | --- | --- |
| Who asks | Hospital staff | Hospital staff, or any person whose identity was checked |
| Who is asked | The blood bank, for bags from its shelf | The public, for donors |
| Who can read it | That hospital and the blood bank | Everyone |
| Number | `REQ-2026-000007` | `APL-2026-000016` |

A hospital can do both for the same patient: the page of a request has a button "Ask the public for donors", which opens the appeal form already filled in. One request has at most one appeal.

## The journey of one appeal

```mermaid
stateDiagram-v2
    [*] --> OPEN: posted (on the board at once)
    OPEN --> FULFILLED: the last bag was given, or the owner says the blood was found
    OPEN --> CLOSED: the owner says it is no longer needed
    OPEN --> EXPIRED: 2 days after the needed-by date
    EXPIRED --> OPEN: the owner sets a new date
    OPEN --> REMOVED: the blood bank takes it down, with a reason
    REMOVED --> OPEN: the blood bank puts it back
    FULFILLED --> [*]
    CLOSED --> [*]
```

| State | On screen | Meaning |
| --- | --- | --- |
| `OPEN` | The urgency (Routine, Urgent, Emergency) | On the board, taking offers |
| `EXPIRED` | Date has passed | Nobody closed it and the date is more than 2 days ago. Not stored: worked out from the date, like an expired bag |
| `FULFILLED` | Blood found | Ended well |
| `CLOSED` | Closed | Ended by the owner for another reason |
| `REMOVED` | Taken down | Ended by the blood bank. To the public and to donors the address answers "not found" |

There is no approval step before an appeal shows. In an emergency an hour of waiting for a moderator costs more than it protects. Instead, the door is narrow (only checked identities and hospitals can post) and the way out is fast (anyone signed in can report, the blood bank can take down in one step).

## What a stranger can see

One function, `publicAppeal()` in `app/api/src/lib/appeals.ts`, builds everything the public gets. It is an **allow-list**: a field reaches the public only if it is written there by name. A column added to the database later stays private until someone adds it on purpose.

| Public | Never public |
| --- | --- |
| Appeal number, blood group, bags needed, given and still missing | The patient's name (it is never asked for, so it cannot leak) |
| Urgency, reason (surgery, accident, ...), needed-by date | Who posted it: the page says only "the hospital" or "a verified person" |
| Hospital name and city | The contact name, phone number and note |
| How many donors offered, when it was posted | Which donors offered, or were asked |
| | Whether it belongs to a hospital request |

The only text a person types that reaches the public is a hospital name, when the hospital is not one of PCBB's. It may hold letters, digits and simple punctuation, and fewer than 7 digits, so a phone number cannot be slipped onto the board that way. The city comes from a fixed list.

## Offers: how two people get each other's number

1. A signed-in donor opens an appeal and presses **I can donate**, after ticking "share my name and phone number with the person who posted this appeal".
2. From that moment the donor sees who to ask for, the number and the note. The owner sees the donor's name and number on the appeal's page. Nobody else sees either. Blood bank staff see the owner's number masked (`0347-*****63`).
3. The owner marks the offer **Gave blood** (with the day) or **Not needed**. When the last bag is given, the appeal closes itself as "Blood found".
4. The donor confirms: **Yes, I gave blood**. Only then does the donation go on the donor's record (see "Recording the donation" below). The donor may also say it first, and the owner confirms.
4. The numbers stop being sent as soon as the offer is taken back, marked, or the appeal ends. The API does not send them, so there is nothing for the page to hide.

The server decides whether a donor may offer and says why not, in words: wrong blood group for this patient, under 18 or over 65, gave blood less than 84 days ago, the appeal already has enough donors, or the donor already has three offers standing.

## Recording the donation

A donor who answers an appeal gives blood at the patient's hospital. Nobody from the blood bank is there, so the system needs another way to know that it happened.

**Rule: both people say so.** The person who posted the appeal says "this donor gave blood", and the donor says "yes, I gave blood". Either may go first and names the day. When both have said it, the server makes an ordinary donation record in the same database transaction as the second "yes".

| What follows from the record | How |
|---|---|
| The 84-day wait | The donor's last donation date moves, so every eligibility check counts it |
| Thank-you gift | Issued with the record, by the same rule as at the counter (only for a donation in the last 7 days) |
| Points, badges, university leaderboard | They read donation records, so nothing else changed |
| "Two rides without a donation" | The rule reads the last donation date, so the donor is no longer refused |
| Stock | No bag is made. The blood went to the patient and never entered PCBB's fridge. The record shows "For an appeal" in place of a bag number |

Rules, all enforced on the server (`app/api/src/lib/appealDonations.ts`):

- The day must be between the day the donor offered and today, and at most 14 days back.
- The counter's rules hold: no donation less than 84 days after the last one, none dated before a later one. If they forbid it, nothing is recorded and **only the donor** is told why. The owner sees "confirmed by the donor" and learns nothing about the donor's history.
- If the blood bank's staff already recorded a donation for that donor on that day, that record is linked. No second record, no second gift.
- The donor can answer "No, I did not". Nothing is recorded, and the blood bank sees the disagreement on the appeal.
- The owner can undo "Gave blood" until the donor confirms. After that the record is the donor's, and only the blood bank can change it.
- Nothing is confirmed on an appeal the blood bank took down.
- An owner can still confirm a donor's "I gave blood" after the appeal has ended.

Why two confirmations (for the security report):

| If this were enough | What could go wrong |
|---|---|
| The owner's word alone | A stranger could write on a donor's medical record and lock them out of donating for 12 weeks |
| The donor's word alone | A donor could award themselves points and a Rs 500 gift |
| Both (chosen) | Two identity-checked accounts must agree. Two people who cheat together gain one gift per donor every 84 days, and that donor cannot donate anywhere in between |

Every step is written to the activity log: `OFFER_DONATED`, `DONATION_CLAIMED`, `DONATION_CONFIRMED`, `DONATION_DENIED`, `CREATE Donation`, `GIFT_ISSUED`.

New API calls: `POST /api/appeals/:id/offers/gave` (donor: yes), `POST /api/appeals/:id/offers/not-given` (donor: no, or take it back). `POST /api/appeals/:id/offers/:offerId/mark` now takes an optional `donatedOn`.

Not built: the blood bank cannot yet settle a disputed claim from a screen, and the volume is not measured (a standard 450 ml bag is assumed and the record says so).

## Direct requests

"Direct request by the user, direct reception by the user": the person who posted an appeal can ask a matching donor straight away instead of waiting for one to pass by.

- A donor is asked **only if they switched it on** ("Let people who need blood ask me directly", off by default, on the page My appeals and offers).
- The owner gets a short list of donors who could give to this patient today: blood group, city, and "new donor", "has given before" or "regular donor". **No name, no number, no donor ID.** Each line carries a handle that works for this one appeal only, so lists cannot be compared between appeals to follow a donor around.
- Pressing **Ask** puts the request in the donor's account. The dashboard says "1 person has asked you directly to donate blood".
- The donor answers **Yes, I can donate** (it becomes a normal offer and the numbers are shared) or **No, I cannot** (the owner sees that a donor declined, never who).
- An owner may ask 5 donors per bag. A donor with 3 unanswered requests is not offered to anyone else until they answer.

## The rules, and where each one lives

All numbers are in `app/api/src/lib/rules.ts`, each with its reason beside it.

| Rule | Value | Why |
| --- | --- | --- |
| Who can post | Hospital staff, or a donor account whose CNIC was checked with the ID service | Every appeal traces back to one real identity |
| Bags per appeal | 1 to 10 | Same ceiling as a hospital request |
| Needed-by date | Today up to 14 days ahead | The board is for need that is near |
| Stays on the board | Until 2 days after the date | Old appeals do not pile up, and nobody has to remember to close |
| Open appeals at a time | 2 per person, 20 per hospital | One account cannot fill the board |
| Offers a donor may have standing | 3 | An offer shows a phone number. Nobody can "offer" everywhere to collect numbers |
| Offers an appeal takes | 3 per bag still needed | Enough donors to phone, and no more numbers shared than are of use |
| Direct requests | 5 per bag, per appeal | Enough to find someone, too few to work through the donor list |
| Reports | One per person per appeal | A report is a signal, not a vote |
| Posting | 10 an hour per address | Rate limit |
| Offers and direct requests | 20 an hour | Rate limit |
| Reading the board | 120 a minute | Rate limit on the one route that needs no login |

## Who may do what

| | Visitor | Donor (verified) | Hospital staff | Blood bank, admin | Auditor | Lab |
| --- | --- | --- | --- | --- | --- | --- |
| Read the board and an appeal | yes | yes | yes | yes | yes | yes |
| Post an appeal | | yes | yes, for their own hospital | | | |
| Offer to donate, answer a direct request | | yes, not on their own appeal | | | | |
| See the contact number | | only with a standing offer | owner only | masked | masked | |
| See donors who offered, ask donors, edit, close | | owner only | owner only | | | |
| Report an appeal | | yes | yes | | | yes |
| See who posted, read reports | | | | yes | yes | |
| Take down, put back | | | | yes | | |

The screens never decide this. Every answer from the API carries a list of what this person may do (`viewer.can`), and the page draws exactly those buttons.

## The data model

Three tables and one switch, all additions (nothing existing changed):

- **`Appeal`**: who posted it, the hospital (when staff posted it), the request it is for (optional, unique), blood group, bags, urgency, reason, needed-by date, hospital name and city, the contact name, phone and note (**encrypted**, like every personal detail in PCBB), status, and who took it down and why.
- **`AppealOffer`**: one row per donor per appeal. Status `INVITED` (asked directly, no answer yet), `DECLINED`, `OFFERED`, `WITHDRAWN`, `DONATED`, `NOT_NEEDED`. `direct` says it began as a direct request.
- **`AppealReport`**: one row per person per appeal, with a reason and an optional note.
- **`Donor.openToRequests`**: the donor's switch for direct requests, off by default.

## The API

Everything is under `/api/appeals` (`app/api/src/routes/appeals.ts`).

| Route | Who | What it does |
| --- | --- | --- |
| `GET /` | anyone | The board, most urgent first. Filters: blood group, "a donor of group X can help", city, urgency |
| `GET /:id` | anyone | One appeal. A signed-in person also gets `viewer`: their part in it |
| `GET /summary` | anyone | Counts for the dashboard line |
| `GET /options`, `POST /` | signed in | What the form needs, and posting |
| `GET /mine` | signed in | Requests sent to me, appeals I posted, my offers |
| `POST /availability` | donor | The switch for direct requests |
| `POST /:id/offers`, `/offers/withdraw`, `/offers/decline` | donor | Offer (or accept a direct request), take back, decline |
| `PATCH /:id`, `POST /:id/close`, `/offers/:offerId/mark` | owner | Edit, close, record what became of an offer |
| `GET /:id/donors`, `POST /:id/donors/ask` | owner | Matching donors without names, and asking one |
| `POST /:id/report` | signed in, not the owner | Report |
| `GET /manage`, `POST /:id/remove`, `/restore` | blood bank | Overview, take down, put back (auditor: overview only) |

## Security decisions

For the Network Security report. Each is covered by a test.

1. **Allow-list for public data.** `publicAppeal()` names every public field. A test reads the raw public answer and checks that no name, phone, account ID or encrypted column is in it.
2. **Accountability instead of pre-approval.** Posting needs an identity checked with the ID service, or a hospital account. An appeal can always be traced by staff, never by the public.
3. **Phone numbers are disclosed late, to one person, and for a limited time.** Both sides must act (post, offer), the donor ticks a consent box each time, and the number is withdrawn by the server when the offer or the appeal ends.
4. **Harvesting is capped twice.** A donor cannot hold more than 3 offers, an appeal cannot take more than 3 offers per bag, and direct requests are limited per appeal and per donor.
5. **Direct requests are opt-in and anonymous.** Donors are listed by blood group and city only, behind a per-appeal handle (an HMAC of appeal and donor). A declined request does not reveal the donor.
6. **A taken-down appeal answers 404**, the same as one that never existed, to everyone except its owner and staff.
7. **Contact details are encrypted at rest** with the same AES-256-GCM keys as CNICs and phone numbers. No new secret is needed.
8. **Everything is in the audit log** (post, offer, direct request, accept, decline, mark, close, report, remove, restore), without phone numbers in the detail.
9. **The public route is rate limited** and answers `Cache-Control: no-store` for a signed-in person, so a shared computer does not keep someone's contact card.

## Design decisions for the screens

For the HCI report.

- **A list, not a wall of cards.** The board is one list. Each row is one sentence ("3 bags of AB- at City General Hospital"), a coloured urgency label that also has an icon and a word, and one line of facts. The whole row is the link.
- **The filter speaks the donor's language.** "Your blood group" shows every patient that group can give to, so a donor does not need to know the compatibility table. The page of an appeal still shows it ("Blood of these groups suits an AB- patient").
- **One clear action per person.** A visitor sees "Sign in to offer", a donor "I can donate", a donor who was asked "Yes, I can donate / No, I cannot", the owner the donors and "Gave blood". The server tells the page which.
- **Reasons, not dead buttons.** A donor who cannot offer is told why in a sentence.
- **Consent is explicit and close to the action**: the tick box sits directly above the button and says what is shared with whom, and when it stops.
- **WhatsApp first.** Appeals travel by WhatsApp in Pakistan, so "Pass it on" leads with it. The message holds the public facts and the link, nothing else.
- **Checked**: no accessibility faults from axe on the board, the appeal page (as visitor, donor and owner), the form, My appeals and the blood bank's overview. No sideways scrolling at 390, 1024, 1280 and 1440 pixels. The checks found, and the code now fixes, a list of terms that screen readers could not read as one, and link names that lost a space.

## How it was tested

| Where | Tests | What they cover |
| --- | --- | --- |
| `app/api/src/appeals.test.ts` | 37 | The public answer holds nothing private. Who may post, with every refusal. Offers: compatibility, age, 84 days, both caps, own appeal. Numbers appear with a standing offer and disappear after. Owner actions and the automatic "Blood found". Direct requests: opt-in, anonymity, accept, decline, limits. Reports. Take down and put back, and 404 for everyone else |
| `app/api/src/appealDonations.test.ts` | 18 | A donation is recorded only when both sides say so, in either order. The 84 days, the gift, the points and the ride rule follow. Neither side alone, nobody for someone else, one record however often the button is pressed, nothing on a taken-down appeal. The day limits. The donor alone learns why a donation could not be recorded |
| `app/web/src/pages/Appeals.test.tsx` | 51 | Each screen as each kind of person: what is shown, what is sent, what is refused before sending. Accessibility checks |
| `infra/prod/smoke-test.sh` | 9 more checks | On a running system: the board answers a visitor and carries no private field, private routes need a login, a donor is refused the blood bank's overview |

Totals with the invite and leaderboard features merged in: 190 API tests and 147 web tests.

## The demo data, and how to try it

The seed adds 16 appeals (12 open, in 8 cities and every urgency; one fulfilled, one closed, one out of date, one taken down after two reports) and gives 30 of the demo donors an account, `person1@pcbb.test` to `person30@pcbb.test`, with the same password as the other demo accounts. Hospital names other than PCBB's three are invented.

| Sign in as | To see |
| --- | --- |
| nobody | `/appeals`: the public board |
| `donor@pcbb.test` | A direct request waiting for an answer, an appeal of their own with a donor who offered and a list of donors to ask, and an offer with the contact card |
| `person1@pcbb.test` | The other side of that direct request: the person who asked |
| `hospital@pcbb.test` | A hospital's appeals. One belongs to the emergency request for AB- |
| `bank@pcbb.test` | Appeals in the menu: every appeal with who posted it, one reported, one taken down |

Servers that are already running get the demo appeals on the next deploy (`DEMO_DATA_VERSION` 5 in `infra/prod/deploy.sh`).

## What is not built

- **No notifications.** There is no email or SMS in PCBB yet, so a donor finds a direct request on their dashboard, not on their phone.
- **No map or distance.** Matching is by city name.
- **No automatic hiding after several reports.** Only staff take an appeal down, so a group of accounts cannot silence a real one.
- **Pre-approval by staff** was left out on purpose (see above). It could be added as a setting for appeals posted by persons.
