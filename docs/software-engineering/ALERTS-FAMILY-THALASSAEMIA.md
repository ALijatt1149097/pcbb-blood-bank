# Emergency alerts, family circle and thalassaemia support

Three features that match donors to people who need blood. This page says what each does, the rules behind it, who may see what, and how it is tested.

## 1. Emergency alerts

When blood is needed urgently, PCBB asks the donors who can actually help: a blood group that is safe for the patient, living in the same city or one within 50 km, old enough, and rested 12 weeks since their last donation.

- An **emergency** request that the shelf cannot cover with the patient's own group sends an alert by itself, at the moment the hospital files it. An **urgent** request is the blood bank's decision ("Alert donors" on the request's page, or a free-standing alert).
- Before sending, staff see how many donors it reaches, by blood group and city, and the exact words. No donor is named before the alert is sent.
- A donor answers with one press: "I can come" or "Not this time". Staff can type in an answer taken by phone, and it is marked as such.
- An alert goes to at most 40 donors, the best matches first. A donor is asked at most once in 24 hours. An emergency alert asks for 12 hours, an urgent one for 24. It also stops as soon as the request is approved or withdrawn. No nightly job is needed: "is it still open" is worked out when someone looks.
- Donors can switch alerts off. A donor whose blood once failed a screening test is never asked.

PCBB has no SMS or email service. Alerts are shown inside the app, and donors without an account are reached by phone. The words a text message would carry are already stored on each alert.

## 2. Family circle

A donor keeps the blood groups of up to 12 relatives and friends. "Find blood" for one of them shows: the groups that person can be given, who in the circle could give, whether the blood bank has those groups (as "in stock", "running low" or "none", never a number), and roughly how many registered donors nearby could give today ("fewer than 5", "10 or more").

## 3. Thalassaemia care plans

A patient with thalassaemia needs blood every few weeks for life.

- The **hospital** registers the patient by its own patient number (no name), with bags per transfusion (1 to 3), days between transfusions (14 to 42) and the next date. It records each transfusion, and can pause or end the plan.
- **Donors** join the regular donor programme themselves. Nobody is enrolled for them.
- The **blood bank** sees the best candidates for each patient and invites them. The donor says yes or no.
- Panel size = (84 ÷ days between transfusions, rounded up) × bags + 1 in reserve. For one bag every 28 days that is 4 donors.
- The app works out whose turn it is. A donor gives 2 to 7 days before the transfusion, then rests 84 days. Each coming transfusion shows "Donor ready", "No donor yet" or "From stock".
- A donor is on one panel at a time.

## Who may see what

| | Donor | Hospital | Blood bank, admin | Auditor | Lab |
|---|---|---|---|---|---|
| Alerts sent to me, and my answer | yes | | | | |
| List of all alerts, donors asked | | counts only, for its own request | yes | read only | |
| Send or close an alert, note a phone answer | | | yes | | |
| Family circle | own only | | no (403) | no | |
| Care plans | | own hospital only, no donor names | all, with donor names | read only | |
| Invite donors to a panel | | | yes | | |
| My panel place and next turn | yes, without patient number | | | | |

## Security and privacy decisions (for Network Security)

- **The alert carries no patient data.** Blood group, hospital and city only.
- **Hospital and donor never learn each other's identity.** The server leaves donor names out of what it sends a hospital, and the patient number out of what it sends a donor. The screens have nothing to hide because they never receive it.
- **The family circle is private even from staff.** Names are encrypted with AES-256-GCM like other personal data. A name that contains 5 or more digits is refused, so nobody stores a CNIC or phone number there.
- **Numbers that could identify someone are blurred.** Stock is shown to donors as levels, and nearby donors as a band.
- **No phone numbers in alert lists.** Staff open the donor's record for the number, and that is written to the audit log.
- **Consent.** Alerts are on by default and can be switched off. The regular donor programme is off until the donor joins.
- **Race conditions.** Answers and state changes use "only if still in that state" updates, so a double click or two staff members cannot record two outcomes.
- Sending alerts is rate limited (20 in 15 minutes). Every send, close, invitation and answer is written to the audit log without personal data.

## Tests

- API: `alerts.test.ts` (33), `family.test.ts` (13), `carePlans.test.ts` (29).
- Web: `Matching.test.tsx` (40), each screen as each role, with automatic accessibility checks.
- Live checks in `infra/prod/smoke-test.sh`: 11 more.

## Demo data

The seed adds 136 regular donors, 6 care plans in three hospitals, 3 alerts (one finished, one automatic, one waiting for the demo donor), a family circle and a panel invitation for `donor@pcbb.test`, and the account `hospital3@pcbb.test` (Seaview Teaching Hospital).

## Not built

- Real SMS, WhatsApp or email delivery.
- Alerts for public requests (appeals). `sendAlert` is ready to be called for them.
- Distance by address. "Nearby" uses city centres.
- Reminders to a regular donor before their turn.
