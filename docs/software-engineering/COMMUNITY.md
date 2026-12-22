# Invites, the university leaderboard, "your blood reached a hospital", share cards and trust marks

Five features that give a donor a reason to come back, to bring friends and to trust what they see.
This page explains what each one does, the rules behind it, how it is built,
and the privacy decisions that shaped it.

| Feature | Where | Who can see it |
| --- | --- | --- |
| Invite a friend | `/community`, and the public page `/invite/<code>` | The donor (their own invites only) |
| University leaderboard | `/leaderboard` (public) | Everyone |
| "Your blood reached a hospital" | `/community` | The donor (their own donations only) |

## 1. Invite a friend

Every donor has an invite code of 8 characters (for example `MBYG-ES4G`) and a
link that holds it. The donor sends the link on WhatsApp or copies it.

1. The friend opens the link and sees an invitation page.
2. The friend creates an account in the normal way, with the NADRA check.
3. The app remembers the code in the browser and hands it in after the first sign-in.
4. When the friend gives blood for the first time, the inviter earns 50 points and the friend earns 50 points.

Rules (all in `app/api/src/lib/communityRules.ts`):

- 50 points for the inviter and 50 for the friend, once per friend.
- A code can be entered only in the first 14 days of an account, so old donors cannot be "invited" for points.
- One inviter per account, for good. Nobody can use their own code. Two people cannot invite each other.
- Points are earned at the donation, whatever the lab result is. Otherwise the points would reveal a test result.
- Because every account passes the NADRA check and one CNIC gets one account, a person cannot invite themselves with fake accounts.

## 2. University leaderboard

A donor can say which university they give blood for (27 universities in the
eight demo cities). Every donation they make then counts for it. The public
page ranks universities by donations, this year or all time.

- Universities are ranked, never people. No donor is named anywhere on the page.
- A university is listed only once 3 donors have joined it. Below that the page says only how many universities are "getting started".
- A donor can change university once every 30 days, so people cannot hop to the leader.
- Ties share a place (two universities on 8 donations are both 8th).
- The board is worked out once a minute and remembered, so a busy day costs the database one question a minute.

## 3. "Your blood reached a hospital"

When a hospital confirms that a delivery arrived, the donor whose bag was in
it sees a line such as "Reached City General Hospital, Lahore on 2 Sept 2026".
The menu shows a small count until the donor has opened the page.

- The donor is told the hospital and the day. Never the patient, the ward or the reason.
- A bag that was discarded, expired or is still in stock shows nothing at all. The donor cannot tell these cases apart, so a failed lab test is not revealed through this screen.

## 4. Share card for WhatsApp

Every public appeal has a short link, `/s/<id>`. Pasted into WhatsApp it shows
a title and a picture of the appeal: the blood group in a red drop, how many
bags, the hospital, the city, the date and who stands behind it. The appeal
page shows the same picture with a "Save the picture" link.

- WhatsApp does not run JavaScript, and the website is a JavaScript app, so WhatsApp would see an empty page. The short link is answered by the API with a tiny plain page that names the title and the picture, and sends a real browser on to the appeal.
- The picture is drawn on the server (1200 x 630, the size chat apps expect): first as an SVG, then turned into a PNG. Letters are turned into shapes with a font file that ships with the API, so the server needs no installed fonts.
- The card is built only from `publicAppeal()`, the one function that decides what a stranger may read. It cannot hold a name or a phone number.
- Every card carries the line "Demo system for a university project", so a forwarded picture cannot be mistaken for a real request.
- An appeal the blood bank took down answers "not found" for its link and its picture, exactly like the page. An ended appeal gets a grey card that says it has ended.

## 5. Trust marks and reporting

An appeal shows who stands behind it:

- **Posted by the hospital** or **Posted by a verified person** (an account that passed the NADRA check). This came with the public appeals.
- **Checked by the blood bank**, in green. Blood bank staff give it with one button after phoning the hospital, and can take it back. It shows on the appeal, on the board and on the share card.
- The **report button** for a fake or wrong appeal, and the blood bank's "take it down" with a reason, also came with the public appeals (see the appeals write-up).

The public learns that an appeal was checked, never by whom. Giving and taking back the mark is written to the audit log. Only an open appeal can be marked.

## How it is built

**Computed, not stored.** Whether a friend has donated, how many points an
invite earned and whether a bag reached a hospital are all read from the
records that already exist (donations, blood bags, hospital requests). Nothing
is copied, so nothing can fall out of step, and the donation and request code
did not have to change.

Two new tables, added at the end of `schema.prisma`:

- `CommunityProfile`: one per donor. Invite code, chosen university, when it was changed, when updates were last seen.
- `Referral`: who invited whom. `inviteeId` is unique, so a person can be invited once.

A third table, `AppealCheck`, holds the "checked" mark: one row per checked appeal.

API (all under `/api`):

| Method and path | Who | What |
| --- | --- | --- |
| `GET /community` | Donor | Invite code and counts, university and its place, updates |
| `GET /community/unseen` | Donor | The number for the menu |
| `POST /community/impact/seen` | Donor | Marks updates as seen |
| `POST /community/invite/accept` | Donor | Hands in a friend's code |
| `PUT /community/campus` | Donor | Join, move or leave a university |
| `GET /invites/:code` | Public | Answers only "valid" or "not valid" |
| `GET /leaderboard?period=year\|all` | Public | The standings |
| `GET /share/appeals/:id` (as `/s/:id`) | Public | The link preview page |
| `GET /share/appeals/:id/card.png` | Public | The share picture |
| `POST /appeals/:id/check`, `/uncheck` | Blood bank | Give or take back the mark |

Code: `app/api/src/routes/community.ts` and `lib/community.ts`, `lib/impact.ts`,
`lib/leaderboard.ts`, `lib/campuses.ts`. Screens: `app/web/src/pages/Community.tsx`,
`Leaderboard.tsx`, `InviteLanding.tsx`.

## Privacy and security decisions (useful for Network Security)

| Risk | What stops it |
| --- | --- |
| An invite link reveals who sent it | The link holds a random code only. The public check answers yes or no, with no name. |
| An inviter learns who joined or who donated | Friends are shown as "A friend joined on <date>", never by name. |
| Guessing invite codes | 31 letters and digits, 8 long (about 850 billion codes), and 30 guesses per 15 minutes per address. |
| Farming points with fake accounts | One account per CNIC (NADRA check), 14-day window, no self-invite, no mutual invites. |
| The leaderboard exposing one person's donations | A university needs 3 members to be listed. |
| A donor working out a lab result | Points do not depend on the result, and bags that never reached a hospital show nothing. |
| Learning about a patient | Updates carry the hospital and day only. |
| A share card leaking who posted or a phone number | The card and preview are built from `publicAppeal()` only. Tests look for the contact name and number in both. |
| Code hidden in a hospital name (injection) | On the card, letters become shapes, so text is never read as SVG code. In the preview page every value is escaped. The page has no script. |
| A forged Host header poisoning the preview links | A Host that is not a plain host name is refused. |
| A fake appeal looking official | Only blood bank staff can give the green mark, and each change is in the audit log. |
| Abuse of the public endpoints | Rate limits on all of them, and the leaderboard is cached for a minute. |
| Changing someone else's university or invite | Every signed-in route works on the caller's own donor record only. Changes are written to the audit log. |

## HCI notes

- The Community page uses lines and space instead of boxes, with one clear action per part.
- The WhatsApp button comes first because that is where blood requests in Pakistan already travel.
- Codes leave out letters and digits that look alike (no O, 0, I, 1, L) and are shown in two groups of four.
- The leaderboard is a real table for screen readers, with a bar for a quick visual read. On a phone it keeps only place, university and donations.
- Automated accessibility checks (axe) pass on all three pages, at laptop and phone widths, with no sideways scroll.

## Tests

- API: 27 tests in `app/api/src/community.test.ts` (invite rules, university rules, leaderboard, updates) and 11 in `share.test.ts` (card, link preview, the mark).
- Pages: 18 tests in `app/web/src/pages/Community.test.tsx` and 6 in `Trust.test.tsx`, including accessibility checks.
- The live check (`infra/prod/smoke-test.sh`) gained 11 checks.

## Limits, said plainly

- The university is the donor's own choice. PCBB does not check that they study there.
- The university names are real, the numbers are demo data.
- A university with 3 members of whom one has donated shows that one person's count, without a name. Raising the limit to 3 donors who gave would close this.
- Showing a new "reached a hospital" update live in a demo takes a full cycle: donate, lab release, hospital request, dispatch, hospital confirms. Bags are picked oldest first, so a brand-new bag is rarely the one sent.
- WhatsApp keeps a link's picture for a while. A mark given after the link was first shared may not show in chats where it was already pasted.
- The card uses Latin letters. A hospital name typed in Urdu is left off the card (the city stays).
- "Checked by the blood bank" is a person's word after a phone call. The system records who gave it, it cannot prove the call was made.
- Invite points are counted by `invitePointsFor()`. They join the donor's total on the rewards screen once the rewards work is merged.
