# The home page: design, reasons and evidence

This page explains why the PCBB home page looks and behaves the way it does, which usability and accessibility rules it follows, and how each claim was checked. It is written so you can lift parts of it into the Human-Computer Interaction report. The last sections cover the software engineering behind the page and a short test you can run with real people.

The home page is the screen at the address `/`. Anyone can open it without signing in.

## Who visits, and what they want

A home page has to serve people who arrive with different goals. Listing them first decided what goes on the page and in what order.

| Visitor | What they came to do | Where the page answers it |
| --- | --- | --- |
| Someone thinking of giving blood | Find out what PCBB is, whether they qualify, and how to join | Headline, "Can I donate today?", "How it works", **Become a donor** |
| A donor who already has an account | Sign in and see their record | **Sign in**, always in the top bar |
| Someone who is locked out | Get their login ID or password back | "Can't get in?" card, the questions list, the footer |
| Blood bank or hospital staff | Sign in. Learn that staff accounts are not made on the public form | **Sign in**, and the question "I work at a hospital or the blood bank" |
| A lecturer or examiner | Understand quickly what the system does and that it really runs | Demo notice, live totals, "What PCBB does", "Your data" |
| Someone already signed in who returns to `/` | Get back to their work | **Open dashboard** replaces the sign-in buttons |

Signing in and creating an account, the two most common goals, are one click away wherever the visitor is on the page. The other goals are reached from the top bar or from the four start cards just below the headline.

## The page from top to bottom

The order follows the questions a newcomer asks, most urgent first: What is this? Is it real? What can I do here? Who is it for? How does it work? Can I take part? Is it safe? What if something goes wrong?

| # | Part | What it is for |
| --- | --- | --- |
| 1 | Demo notice | One dark line saying this is a university demo with made-up records. It comes first so nobody mistakes PCBB for a real blood service |
| 2 | Top bar | Logo, links to the five parts of the page, **Sign in** and **Create account**. It stays in view while you scroll, and marks the part you are reading |
| 3 | Headline | What PCBB is in two short sentences and one paragraph, the two main actions, and a picture of the record a donor gets |
| 4 | PCBB right now | Three totals counted from the database. Proof that a working system is behind the page |
| 5 | Where would you like to start? | Four large cards: become a donor, sign in, can't get in, can I donate today |
| 6 | What PCBB does | The three groups the system serves, in the order blood travels: donors, blood bank, hospitals. Parts that are not built yet are marked "Coming next" |
| 7 | How it works | Four numbered steps from sign-up to the next donation |
| 8 | Two quick checks | "Can I donate today?" and "Who can your blood help?". Both work without an account |
| 9 | Your data | Six safeguards in plain words, and one CNIC shown three ways: on the card, in staff lists, and as stored |
| 10 | Questions | Six common questions. Each answer stays folded away until asked for |
| 11 | Closing invitation | The main action once more, for people who read to the end |
| 12 | Footer | What PCBB is in one sentence, every way in, links to each part, and an emergency note |

Screenshots: `HCI-01-home-desktop-full-page.png`, `HCI-02-home-desktop-first-screen.png`, `HCI-03-home-what-pcbb-does.png`, `HCI-04-home-how-it-works.png`.

## Usability rules the page follows

### Nielsen's ten heuristics

Jakob Nielsen's ten heuristics are the most widely used checklist for judging an interface. This table shows what the home page does for each one.

| Heuristic | On the home page |
| --- | --- |
| 1. Visibility of system status | The totals show a grey placeholder while loading, then the numbers, or a plain "cannot be loaded" note. The top bar highlights the part of the page in view. A signed-in visitor reads "You are signed in as …". Answers from the two tools appear directly under the control that produced them. Each screen sets its own browser tab title |
| 2. Match between system and the real world | Words people already use: "CNIC", "the date of issue printed on your card", "login ID", "12 weeks (84 days)". Dates are written as `14 Jan 2027`. Blood groups are written as on a donor card. The three groups appear in the order blood really travels |
| 3. User control and freedom | The logo leads home from every public screen, and sign-in, register and recover each have a "Back to the home page" link. Escape closes the phone menu. The browser's Back button works with the links inside the page. Nothing plays, pops up or moves by itself |
| 4. Consistency and standards | The page uses the same buttons, form fields, colours and type as the screens behind the login, because they are the same components in the code. The main action is always a solid red button and the second action an outlined one. The logo is top left and sign-in top right, where people expect them |
| 5. Error prevention | The date box does not accept a future date. The age box opens the number keypad on a phone and takes three digits at most. A blood group is picked from eight buttons, not typed. "Coming next" labels stop people hunting for features that do not exist yet. Staff are told that the public form is not for them before they try it |
| 6. Recognition rather than recall | The donation rules are printed under the check that uses them. The compatibility chart shows all eight groups at once and ticks the ones that match, so nothing has to be remembered. The example record shows what a donor will get before they sign up |
| 7. Flexibility and efficiency of use | A returning user signs in with one click from anywhere on the page. Keyboard users can skip the top bar. Each part has its own address (for example `/#check`), so it can be linked or bookmarked. Signed-in users get **Open dashboard** instead of sign-in buttons |
| 8. Aesthetic and minimalist design | One accent colour. One idea per section. Answers to questions stay folded until wanted. No stock photographs, carousels or pop-ups |
| 9. Help users recognise, diagnose and recover from errors | Messages say what to do, not only what went wrong: "Enter your age in whole years, for example 32". The keyboard moves to the box that needs fixing. "Not yet. You can give again from 14 Jan 2027" gives the date, not only a refusal. A mistyped address shows a "Page not found" screen with two ways out |
| 10. Help and documentation | The questions list, the hint under each form field, the "Can't get in?" card, and the emergency note in the footer |

Screenshots: `HCI-05-home-quick-checks-answered.png`, `HCI-06-home-check-error-message.png`, `HCI-08-home-questions-open.png`, `HCI-16-home-totals-unavailable.png`, `HCI-18-page-not-found.png`.

### Other principles used

| Principle | What it says | How the page applies it |
| --- | --- | --- |
| Fitts's law | Big, close targets are faster to hit | Every button and menu link is at least 44 pixels tall. The four start cards are clickable over their whole area. On a phone the main button fills the width of the menu |
| Hick's law | More choices mean slower decisions | Two buttons in the headline, four start cards, five menu links. The longer lists are inside sections the visitor chose to read |
| Gestalt: proximity and common region | Things that sit together are read as belonging together | Each idea is one card with its own border. Related cards share a row |
| Gestalt: continuity | The eye follows lines and arrows | Arrows between donors, blood bank and hospitals. A line joins the four steps on wide screens |
| Progressive disclosure | Show the essentials, reveal detail on request | Questions open one at a time. Detailed rules sit below the check, not in front of it |
| Serial position effect | The first and last items are remembered best | The main action is in the first screen and again in the last section |
| Response time | Under about 0.1 seconds feels instant | Both tools calculate in the browser, so the answer appears at once with no waiting |
| Credibility | People trust sites that are open about who they are | The demo notice, real totals, specific security facts instead of vague promises, and honest "Coming next" labels |

## Accessibility

The target is WCAG 2.2 level AA, the standard most laws and universities refer to. The table lists what was done and how it was checked. The numbers in brackets are the WCAG success criteria.

| Need | What the page does | How it was checked |
| --- | --- | --- |
| Works with a keyboard alone (2.1.1, 2.1.2, 2.4.3) | Every link, button and form control can be reached with Tab, in reading order. Nothing traps the keyboard. Escape closes the phone menu and returns to its button | Walked through with the keyboard in a real browser. Automated tests for the menu |
| Skip the repeated top bar (2.4.1) | The first Tab shows a "Skip to content" link | Browser test: first Tab lands on it, Enter moves to the content |
| Focus is always visible (2.4.7, 2.4.11) | A 2 pixel blue ring, white on dark backgrounds, appearing at once. Links to a part of the page stop below the fixed top bar, so the heading is never hidden under it | Browser test of twelve Tab stops and of the dark sections. Measured landing position (88 pixels from the top) |
| Screen readers get the structure (1.3.1, 2.4.6, 4.1.2) | Landmarks for the top bar, navigation, main content and footer. One main heading, and headings in order with no skipped levels. Every section is named by its heading. The menu button reports open or closed | axe-core. An automated test of the heading order |
| Pictures and icons (1.1.1) | Decorative icons are hidden from screen readers. The example record is described by its caption | axe-core. Code review |
| Blood groups are read correctly | Screen readers often skip "+" and "-", so each group also carries its name in words: "O negative" | Automated test finds the option by the name "O negative" |
| Answers are announced (4.1.3) | The result of each tool is in a live region, so it is read out when it appears | Automated tests. axe-core |
| Text contrast (1.4.3) | Body text is at least 4.5 to 1 against its background, large text at least 3 to 1 | Measured for 207 pieces of text in the browser, including those on gradients |
| Controls can be told apart (1.4.11) | Form boxes have a border of 4.7 to 1 against white | Calculated from the colour values |
| Not colour alone (1.4.1) | Matching blood groups get a tick and the others are struck through. Results carry an icon and words. "Coming next" is written out | Design review |
| Easy to tap (2.5.8) | Buttons, top bar and menu links, and form boxes are at least 44 pixels tall. Footer links are 36. WCAG asks for 24 | Measured in the browser: nothing under 24 pixels except links inside sentences, which the rule exempts |
| Zoom and small screens (1.4.4, 1.4.10) | No sideways scrolling at 320 pixels wide. At 200% zoom the laptop layout becomes the tablet layout | Measured at 320, 360, 375, 720, 820 and 1440 pixels wide |
| Motion (2.3.3) | Smooth scrolling, the pulsing dot and the card lift are switched off for people who set "reduce motion" on their device | Code review of the motion rules |
| Forms (3.3.1, 3.3.2, 3.3.3) | Every box has a visible label and a hint. An error is written under its box, linked to it for screen readers, and says how to fix it | Automated tests. axe-core |
| Language and titles (3.1.1, 2.4.2) | The page declares English. Each screen has its own tab title | axe-core |
| Without JavaScript | A short message explains that the app needs it | Read in the built page |

Screenshots: `HCI-09-home-keyboard-skip-link.png`, `HCI-10-home-keyboard-focus-ring.png`.

## How it looks, and why

**Colour.** One red, `#b91c1c`, is the brand. It is the colour of the subject, and it is dark enough for white text on it to pass contrast (6.5 to 1). Text and lines are cool greys. One section, "Your data", is deep blue-black: the change of colour signals a change of subject, from what the system does to how it protects people. Green, amber and blue are kept for meaning only: green for yes and done, amber for not yet, blue for links and the focus ring. They are never used as decoration, so they keep their meaning.

**Type.** Two typefaces. Bricolage Grotesque for headings gives the page a character of its own. Figtree for everything else is plain and easy to read at small sizes. Both are free, and both are served from PCBB's own server, because the site's security policy does not allow loading files from other websites. Body text is 16 pixels or larger. Paragraphs have a maximum width, so a line never runs much past 80 characters, which keeps it comfortable to read.

**Layout.** One column of content, at most 1152 pixels wide, centred. Sections alternate between white and very light grey so the eye can see where one ends. Spacing follows a 4 pixel scale, with far more space between sections than inside them, so each section reads as one block.

**Pictures.** There are no photographs. The picture in the headline is a real-looking donor record, built from the same parts as the real screen. It shows the product instead of describing it, and its dates are worked out from today's date and the real waiting rule, so it never goes stale.

**Movement.** Almost none: a soft pulse on the "live" dot, a small lift when the mouse is over a card, and smooth scrolling to a section. All three stop for people who have asked their device to reduce motion.

Screenshots: `HCI-02-home-desktop-first-screen.png`, `HCI-07-home-your-data.png`.

## Phones, tablets and laptops

The page was designed for a phone first and widened from there.

| Screen | What changes |
| --- | --- |
| Phone (under 640 pixels) | Everything is in one column. The top bar keeps the logo, **Sign in** and a menu button. **Create account** moves into the menu as a full-width button. The start cards become a list with the icon beside the text. Step numbers sit beside each step |
| Tablet (640 to 1023 pixels) | Cards go two across. Both account buttons are in the top bar. The menu button remains for the links to parts of the page |
| Laptop and larger (1024 pixels and up) | The links to parts of the page are in the top bar. The headline and the example record sit side by side. The four steps are in a row joined by a line. The two tools sit side by side |

Screenshots: `HCI-11-home-phone-full-page.png`, `HCI-12-home-phone-first-screen.png`, `HCI-13-home-phone-menu-open.png`, `HCI-14-home-tablet.png`.

## The words

The text was written to these rules:

- Short sentences and everyday words. "Scrambled" is used beside "AES-256", not instead of an explanation.
- Buttons say what happens: "Become a donor", "Start step 1", "Check". Never "Submit" or "Click here".
- A link's own text says where it goes, so it still makes sense when a screen reader lists the links out of context.
- Numbers come from the system. The age limits, the 84 days and the haemoglobin level are sent by the server, so the page cannot disagree with what the server enforces.
- Nothing is claimed that is not true today. Stock tracking and hospital requests are planned, so they are marked "Coming next".
- The page says plainly that PCBB is a demo and cannot supply blood, and tells anyone who needs blood to go to a hospital.

## Evidence

All figures were measured on 22 December 2026, on a production build of the site served by nginx with the project's own configuration, on a test machine. They are not measurements of the live server.

| Check | Tool | Result |
| --- | --- | --- |
| Accessibility rules | axe-core 4.14.1 in Chromium | 0 violations in 7 states: home at rest, home with both tools answered and every question open, home on a phone with the menu open, sign in, page not found, home while signed in, donor dashboard |
| Text contrast | Measured in Chromium from the colours actually drawn | 207 pieces of text, all at least 4.5 to 1 (3 to 1 for large text) |
| Laptop quality scores | Lighthouse 13.9.1, desktop | Performance 100, Accessibility 100, Best practices 100, the same in three runs |
| Phone quality scores | Lighthouse 13.9.1, simulated mid-range phone on a slow connection | Performance 98, Accessibility 100, Best practices 100. 98 is the middle of five runs, which gave 96 to 99 |
| Layout stability | Lighthouse | Nothing shifts while the page loads (cumulative layout shift 0) on both |
| Loading speed | Lighthouse | Main content painted in 0.2 seconds on a laptop, 0.8 seconds on the simulated phone |
| Sideways scrolling | Chromium at 320, 360, 375, 720, 820 and 1440 pixels wide | None |
| Web tests | Vitest 5 with Testing Library | 34 pass. They cover both tools' logic, the page as a visitor and as a signed-in user, the fallback when the totals cannot be loaded, the menu, the heading order, and an axe-core check |
| API tests | Vitest with a real PostgreSQL database | 63 pass, 9 of them new for the home page |
| Click-through of the whole app | Playwright, 14 steps from home through sign-in, the donor screens and sign-out | Every step correct, no errors in the browser console |

The phone performance score moves with how busy the test machine is, which is why it is given as the middle of five runs. One earlier run, made while other work was running on the machine, gave 91.

Lighthouse also gives a search engine score of 66. That is on purpose: the page asks search engines not to list it, because a demo with made-up records should not appear in search results as if it were a real blood bank. Lighthouse counts that request against the score. Lighthouse's experimental "Agentic browsing" category was left out of the runs.

Screenshots: `HCI-19-lighthouse-desktop.png`, `HCI-20-lighthouse-mobile.png`.

## What has not been done

Being open about limits is part of a good report.

- **No test with real people yet.** Everything above is expert review and automated checking. Those find rule breaks. They do not show whether a first-time visitor understands the page. The plan in the next section fixes that.
- **Not tried with a real screen reader.** The structure a screen reader needs is in place and tested, but nobody has listened to the page with NVDA, JAWS or VoiceOver. Automated tools catch only some accessibility problems.
- **English only.** A real service in Pakistan would need Urdu, which reads right to left and would need its own layout check.
- **Two parts are announced, not built.** Stock tracking and hospital requests are marked "Coming next".
- **No dark mode.**
- **The short name only.** The page says "PCBB" throughout. If the full name should appear, add it in `Hero.tsx` and `SiteFooter.tsx`.

## A usability test you can run

Five people are enough to find most of the serious problems in a small interface (Nielsen and Landauer). Pick people who have not seen PCBB. Give each one the tasks below, one at a time, and ask them to think aloud. Do not help unless they are stuck for a minute.

**Before the tasks: the five-second test.** Show the first screen for five seconds, then hide it. Ask: "What is this site for?" and "What could you do on it?" Write down the answers word for word.

| # | Task to read out | Counts as done when |
| --- | --- | --- |
| 1 | "You are 30 and gave blood four weeks ago. Can you give blood today? If not, when?" | They state the date the page gives |
| 2 | "Your friend's blood group is A negative. Which groups can receive their blood?" | They answer A-, A+, AB- and AB+ |
| 3 | "You have forgotten your password. Show me where you would go." | They reach the recover screen |
| 4 | "You work at a hospital. How do you get an account?" | They find that the administrator sets it up |
| 5 | "Find out what PCBB does to protect your CNIC number." | They reach "Your data" and can name one safeguard |
| 6 | "Create a donor account for this person." Give them a made-up citizen from the fake NADRA spreadsheet | They arrive at their record |

For each task write down: done without help, done with help, or not done; the time taken; wrong turns; and anything they said. Afterwards give each person the ten-question System Usability Scale. A score of 68 is average, and above 80 is very good.

Put the results in a table like this in the report:

| Task | Done without help | Average time | Main problem seen | Change made |
| --- | --- | --- | --- | --- |
| 1 | 4 of 5 | 38 s | (example) Missed the "Check" button | (example) Button moved beside the boxes |

Then fix the worst problems and say what you changed. A design that was tested, found wanting and improved makes a stronger report than one that claims to be perfect.

## How it is built

Notes for the Software Engineering report. The plain-language tour of the code is in [`docs/HOW-IT-WORKS.md`](../HOW-IT-WORKS.md).

**Small parts with one job each.** `pages/Home.tsx` only puts the sections in order. Each section is a component in `components/home/`. The logic of the two tools is in `lib/eligibility.ts` and `lib/compatibility.ts`, with no screen code in them, so it can be tested without a browser.

**One home for each fact.** The donation rules live in `app/api/src/lib/rules.ts` and nowhere else. The server sends them to the page with the totals. The list of page sections is written once (`HOME_SECTIONS`) and used by the top bar, the phone menu and the footer, and a test fails if a menu link points at a section that does not exist. Blood compatibility is worked out from one rule (the donor must not carry a marker the recipient lacks), not typed in as a table of 64 answers.

**A public address that is safe to leave open.** `GET /api/public/summary` is the only data address that needs no login. It returns three totals and the rules, and nothing about any person. A test checks the exact list of fields, so a later change cannot leak more by accident. The answer is kept for 60 seconds and each visitor is limited to 120 requests a minute, so a flood of visitors cannot become a flood of database queries.

**Nothing private leaves the browser.** The "Can I donate today?" check never sends what is typed. A test proves that no request is made.

**A quiet session check.** The page needs to know whether the visitor is signed in. `GET /api/auth/session` answers "nobody" as a normal answer instead of an error, so an ordinary visit does not fill the browser console and the server log with failures.

**Safe return after sign-in.** A visitor sent to the sign-in screen is taken back to the page they asked for. Only addresses inside the app are accepted, so a crafted link cannot use the sign-in screen to send someone to another website.

**Fast by construction.** The screens behind the login are downloaded only when first opened, so the home page ships less code. Files with a fingerprint in their name are cached for a year, and the page itself is always rechecked, so a new release reaches everyone at once. The two fonts are requested early so text does not jump when they arrive.

**No outside requests.** Fonts and icons are part of the build. The page loads nothing from any other website, so the strict content security policy did not have to be loosened.

**Checked on every change.** GitHub Actions runs the 34 web tests and 63 API tests on each pull request, and the deployment checks the live home page, the totals and the session address before it reports success.

To change something:

| To change | Edit |
| --- | --- |
| A sentence or a question | `components/home/sections.tsx` |
| The headline or the example record | `components/home/Hero.tsx` |
| A "Coming next" label, once the part is built | Set `ready: true` in the `PARTIES` list in `sections.tsx` |
| A donation rule | `app/api/src/lib/rules.ts`. The page follows by itself |
| A colour or typeface | The `@theme` block in `app/web/src/index.css` |
| The links in the top bar | `HOME_SECTIONS` in `components/home/SiteHeader.tsx` |

## Screenshots

The images are in the project's `screenshots` folder, named by the project's `SUBJECT-NN-description.png` rule.

| File | Shows |
| --- | --- |
| `HCI-01-home-desktop-full-page.png` | The whole page on a laptop |
| `HCI-02-home-desktop-first-screen.png` | What a visitor sees before scrolling |
| `HCI-03-home-what-pcbb-does.png` | The three groups, with "Coming next" labels |
| `HCI-04-home-how-it-works.png` | The four steps |
| `HCI-05-home-quick-checks-answered.png` | Both tools after use |
| `HCI-06-home-check-error-message.png` | An error message that says how to fix the problem |
| `HCI-07-home-your-data.png` | The dark section on data protection |
| `HCI-08-home-questions-open.png` | The questions list with answers open |
| `HCI-09-home-keyboard-skip-link.png` | The "Skip to content" link after the first Tab |
| `HCI-10-home-keyboard-focus-ring.png` | The focus ring on a button |
| `HCI-11-home-phone-full-page.png` | The whole page on a phone |
| `HCI-12-home-phone-first-screen.png` | The first screen on a phone |
| `HCI-13-home-phone-menu-open.png` | The phone menu |
| `HCI-14-home-tablet.png` | The page on a tablet |
| `HCI-15-home-signed-in.png` | The page for someone who is signed in |
| `HCI-16-home-totals-unavailable.png` | The page when the totals cannot be loaded |
| `HCI-17-sign-in-with-way-back.png` | The sign-in screen with its link back to the home page |
| `HCI-18-page-not-found.png` | The screen for an address that does not exist |
| `HCI-19-lighthouse-desktop.png` | Lighthouse scores, laptop |
| `HCI-20-lighthouse-mobile.png` | Lighthouse scores, phone |
