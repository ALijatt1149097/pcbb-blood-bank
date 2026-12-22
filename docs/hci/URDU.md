# Urdu in PCBB

PCBB can be read in English or in Urdu. This page explains how that works, what is translated so far, and how to translate the next screen. It is written for the HCI and Software Engineering reports.

## What a visitor sees

- A button at the top of every page shows the name of the other language: **اردو** on an English page, **English** on an Urdu page. One press switches.
- The choice is remembered in the browser, so the site opens in the same language next time.
- In Urdu the whole page turns around: text starts at the right, the menu moves to the right, and arrows point the other way. This is called right-to-left layout.
- Urdu is drawn in **Noto Nastaliq Urdu**, the sloping style of writing that Urdu newspapers and schoolbooks use. Many websites show Urdu in an Arabic-looking style because it is easier to program. Urdu readers find that harder to read, so PCBB uses the style they know.
- Numbers, CNIC numbers, emails, phone numbers and blood groups (O+) stay as they are in both languages, because that is how they are printed on a real CNIC card or a lab report.
- What was typed into a form is kept when the language is switched.

## What is in Urdu today

| Area | Screens |
| --- | --- |
| Public | Home page, donor guide with its two checks, page not found |
| Getting in | Sign in, create an account (both steps), get back into an account, set a password with a code |
| Signed in, everyone | The menu, the top bar and the footer, for every role |
| Donor | The first screen after signing in (My record), My account |
| Blood appeals | The public board, the page of one appeal, My appeals and offers, the form that posts an appeal (for a person and for a hospital) |
| Donor visits | My appointments, booking or changing a visit, the donor card, My rewards with badges and the certificate |
| Rides | A donor's rides, booking a ride, following one ride, and the live map inside the page of one appeal |
| Care | A donor's thank-you gifts, emergency alerts, family circle, and the regular donor (thalassaemia) screen |
| Community | A donor's Community screen (where the blood went, invites, university), the public university leaderboard, and the page a friend's invite link opens |
| Drives and map | Blood drives (the list, one drive for a visitor, a donor, its host and staff, hosting a drive, my drives), the map of centres, and the sign-up step after Google |
| Staff dashboard and donors | The first screen of blood bank staff, hospital staff, the lab and admins, and for staff the donor list, one donor's record (with recording a donation and the one-time code) and registering a donor |
| Stock and requests | Blood stock, one blood bag (lab results, removing a bag), the list of hospital requests, one request (decision, hand-over, delivery, history) and the form a hospital uses to ask for blood |
| Desk, forecast and managing | The donation desk with the card scanner, the shortage forecast with its charts, managing blood drives, and managing public appeals |
| Alerts, plans and the till | Sending an alert and the page of one alert, registering a thalassaemia patient and the page of one care plan, the partner shop's gift till, and what staff see of appointments, rides, gifts, alerts and care plans |
| Admin panel and activity log | The admin control panel (overview and system health, accounts, one account, adding a staff account, hospitals, site settings) and the activity log with its filters and the names of what happened |
| Messages | Mistakes in forms, and the server's sign-in, sign-up and account messages |

**Every screen is in Urdu now**, for visitors, donors, staff, hospitals, the lab, partner shops, auditors and admins. The sentences the server sends (mistakes, refusals and the alert message each donor gets) and the ready-made WhatsApp messages are in Urdu too. A few small things are still in English: the detail column of the activity log, four server sentences that name a form field ("Enter the ..."), and names typed by people.

Server sentences are written in English on the server. A sentence with no changing part is looked up as it is. One with a changing part (a number, a date, a blood group) is matched by its shape in `app/web/src/lib/serverWords.ts`. A sentence added to the server later shows in English until its Urdu is added.

A screen added later, and not translated yet, is not shown half and half. It stays wholly in English and left to right, inside the Urdu menu, with one line in Urdu at the top that says so. Mixing the two would mirror English sentences and tables, which is harder to read than plain English.

## How it works (for the Software Engineering report)

- `app/web/src/lib/i18n.tsx` holds the language code. A screen wraps its English words in `t('...')`. In English `t` gives the same words back. In Urdu it looks them up in the word list.
- `app/web/src/lib/i18n-ur.ts` is the Urdu word list: English on the left, Urdu on the right. It is downloaded only when someone chooses Urdu. So is the Urdu typeface (about 240 KB). An English visit pays for neither.
- Words missing from the list fall back to English, so a screen never goes blank.
- The typeface is served from PCBB itself. The site's security policy does not allow loading files from other websites, and no rule had to be loosened.
- Right-to-left layout uses "start" and "end" in the styling instead of "left" and "right", so one set of styles serves both languages.
- `URDU_PAGES` in `i18n.tsx` lists the screens that are translated. A screen outside the list stays in English.

Automated tests (`app/web/src/lib/i18n.test.tsx`) check that:

1. every piece of text a translated screen shows has an Urdu version (the test reads the source files to find them);
2. no `{name}` placeholder was lost in translation;
3. the switch works, is remembered, and keeps what was typed in a form;
4. an untranslated screen stays wholly in English and says so.

## How to translate one more screen

1. In the screen's file, wrap each piece of text: `Sign in` becomes `{t('Sign in')}`. For a sentence with a link inside, use `rich('Use {link}.', { link: <Link ...> })`.
2. Change `ml-`, `mr-`, `pl-`, `pr-`, `text-left`, `text-right`, `left-`, `right-` in its styling to `ms-`, `me-`, `ps-`, `pe-`, `text-start`, `text-end`, `start-`, `end-`.
3. Add the Urdu for each new piece of text to `i18n-ur.ts`.
4. Add the screen's address to `URDU_PAGES`.
5. Run `npm test` in `app/web`. The test names any text that still has no Urdu.

## HCI notes

- **Match between the system and the real world** (Nielsen's second heuristic): the language and the script people read every day, and dates with Urdu month names.
- **User control and freedom**: the switch is on every page, one press, and can be undone the same way.
- **Consistency**: the switch sits in the same corner of the top bar everywhere. The untranslated screens are consistent inside themselves instead of mixed.
- **Accessibility**: the page tells screen readers its language (`lang="ur"`) and direction (`dir="rtl"`), so they read it with an Urdu voice. An English screen inside the Urdu menu is marked `lang="en"`. The switch names the language in its own script.
- **Honest limit**: the Urdu was written by the project's AI assistant, not by a professional translator. A fluent reader should review the wording before it is used with real users. That review is a good task for the HCI usability test.
