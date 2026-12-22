# The public pages: design, reasons and evidence

This page explains why the PCBB home page and donor guide look and behave the way they do, which usability and accessibility rules they follow, and how each claim was checked. It is written so you can lift parts of it into the Human-Computer Interaction report. The last sections cover the software engineering behind the pages and a short test you can run with real people.

There are two public pages. Anyone can open them without signing in.

| Address | Page | What it is |
| --- | --- | --- |
| `/` | Home | An overview of the platform, the way a product's own website is. It shows no records |
| `/donate` | Donor guide | The donation rules, and two quick tools for people thinking of giving blood |

## Who visits, and what they want

A home page has to serve people who arrive with different goals. Listing them first decided what goes on the pages and in what order.

| Visitor | What they came to do | Where it is answered |
| --- | --- | --- |
| Someone thinking of giving blood | Find out what PCBB is, whether they qualify, and how to join | Headline, "How it works", the donor guide, **Become a donor** |
| A donor who already has an account | Sign in and see their record | **Sign in**, always in the top bar |
| Someone who is locked out | Get their login ID or password back | "Can't get in?" card, the questions list, the footer |
| Blood bank or hospital staff | Sign in. Learn what their role can do, and that staff accounts are not made on the public form | **Sign in**, "Who it is for", and the question "I work at a hospital or the blood bank" |
| A lecturer, examiner or someone judging the system | Understand what the system does, how it is protected, and that it really runs | Live totals, "The platform", "Security and privacy", "Run like a production service" |
| Someone already signed in who returns to `/` | Get back to their work | **Open dashboard** replaces the sign-in buttons |

Signing in and creating an account, the two most common goals, are one click away wherever the visitor is.

## The second version, and what feedback changed

The home page was redesigned once, after the project owner reviewed the first version on the live site. This is worth showing in a report, because design that responds to feedback is the heart of the subject.

| The first version | Feedback | The second version |
| --- | --- | --- |
| The headline had a picture of one donor's record beside it | Do not show this on the public page. Keep details for after sign-in | The picture is gone. The home page shows nothing about any one person, real or example. Records are behind the sign-in |
| The page mixed explanation with two working tools | Give a deep overview of the system only | The home page is only an overview. The two tools moved to a page of their own, the donor guide |
| Three short cards described what PCBB does | Make it like a real, live, commercial product | Nine capabilities, a workspace for each of the six roles, a security section and a section on how the service is run |
| Only the short name, PCBB | The name is Pakistan Central Blood Bank | The full name is in the top bar, the headline paragraph, the footer and the browser tab |

Screenshots of the first version are kept in the `screenshots/home-v1` folder, so the two can be shown side by side.

## The home page from top to bottom

The order follows the questions a newcomer asks, most urgent first: What is this? Is it real? What does it do? Is it for me? How does it work? Is it safe? Is it well made? Where do I start?

| # | Part | What it is for |
| --- | --- | --- |
| 1 | Demo notice | One dark line saying this is a university demo, and that the organisation, people and records are all made up. It comes first so nobody mistakes PCBB for a real blood service |
| 2 | Top bar | Logo with the full name under it. Links to the parts of the page and to the donor guide, **Sign in** and **Create account**. It stays in view while you scroll, and marks the part you are reading |
| 3 | Headline | What PCBB is in two short sentences and one paragraph, and the two main actions. Beside it, a panel called "PCBB right now" with three totals counted from the database and the path blood takes: donors, blood bank, hospitals |
| 4 | Five promises | One line: identity checked with NADRA, personal details encrypted, access by role, every action logged, HTTPS only. Each is explained further down |
| 5 | The platform | Nine capabilities, from verified registration to hospital requests. All nine are built. (Blood stock and hospital requests were marked "Coming next" until they shipped) |
| 6 | Who it is for | One card for each of the six roles, with what that role can do. Things that are planned are marked "Coming next" |
| 7 | How it works | Four numbered steps from sign-up to the next donation |
| 8 | Security and privacy | Six safeguards in plain words, and one CNIC shown three ways: on the card, in staff lists, and as stored |
| 9 | Run like a production service | The path of a request, from the browser to the database, and six practices: cloud hosting, HTTPS, tests, automatic releases, daily backups, limits on guessing |
| 10 | Where would you like to start? | Four large cards: become a donor, sign in, donor guide, can't get in. Hidden for someone who is signed in |
| 11 | Questions | Six common questions. Each answer stays folded away until asked for |
| 12 | Closing invitation | The main action once more, for people who read to the end |
| 13 | Footer | The full name, what PCBB is in one sentence, links in three groups, and an emergency note |

Screenshots: `HCI-01-home-desktop-full-page.png`, `HCI-02-home-desktop-first-screen.png`, `HCI-03-home-platform.png`, `HCI-04-home-who-it-is-for.png`, `HCI-05-home-how-it-works.png`, `HCI-07-home-how-it-is-run.png`.

## The donor guide from top to bottom

| # | Part | What it is for |
| --- | --- | --- |
| 1 | Demo notice and top bar | The same as on the home page. "Donor guide" is marked as the page you are on |
| 2 | Before you give blood | The four rules as large facts: age, time between donations, haemoglobin, the size of a usual donation |
| 3 | Two quick checks | "Can I donate today?" and "Who can your blood help?". Both work without an account, and nothing typed leaves the browser |
| 4 | Invitation and footer | **Become a donor**, then the same footer |

Screenshots: `HCI-21-donor-guide-desktop.png`, `HCI-22-donor-guide-checks-answered.png`, `HCI-24-donor-guide-phone.png`.

## Usability rules the pages follow

### Nielsen's ten heuristics

Jakob Nielsen's ten heuristics are the most widely used checklist for judging an interface. This table shows what the public pages do for each one.

| Heuristic | On the public pages |
| --- | --- |
| 1. Visibility of system status | The totals show a grey placeholder while loading, then the numbers, or a plain "cannot be loaded" note. A small label reads "Live" or "Offline". The top bar highlights the part of the page in view, and marks the donor guide when you are on it. A signed-in visitor reads "You are signed in as …". Answers from the two tools appear directly under the control that produced them. Each screen sets its own browser tab title |
| 2. Match between system and the real world | Words people already use: "CNIC", "the date of issue printed on your card", "login ID", "12 weeks (84 days)". Roles carry the names staff use: blood bank staff, lab technician, auditor. Dates are written as `14 Jan 2027`. Blood groups are written as on a donor card. The three groups appear in the order blood really travels |
| 3. User control and freedom | The logo leads home from every public screen, and sign-in, register and recover each have a "Back to the home page" link. Escape closes the phone menu. The browser's Back button works with the links inside the page. Nothing plays, pops up or moves by itself |
| 4. Consistency and standards | The pages use the same buttons, form fields, colours and type as the screens behind the login, because they are the same components in the code. The two public pages share one frame, so the top bar and footer never change. The main action is always a solid red button and the second action an outlined one. The logo is top left and sign-in top right, where people expect them |
| 5. Error prevention | "Coming next" labels stop people hunting for features that do not exist yet. Staff are told that the public form is not for them before they try it. In the donor guide, the date box does not accept a future date, the age box takes three digits at most, and a blood group is picked from eight buttons, not typed |
| 6. Recognition rather than recall | The top bar, the phone menu and the footer list the same parts in the same order. Each role's card lists what that role can do, so nobody has to work it out. In the donor guide the rules are printed beside the check that uses them, and the chart shows all eight groups at once with the matching ones ticked |
| 7. Flexibility and efficiency of use | A returning user signs in with one click from anywhere. Keyboard users can skip the top bar. Each part has its own address (for example `/#security`), so it can be linked or bookmarked. Signed-in users get **Open dashboard** instead of sign-in buttons |
| 8. Aesthetic and minimalist design | One accent colour. One idea per section. The home page has no forms and no records on it: it is an overview, and the tools have a page of their own. Answers to questions stay folded until wanted. No stock photographs, carousels or pop-ups |
| 9. Help users recognise, diagnose and recover from errors | Messages say what to do, not only what went wrong: "Enter your age in whole years, for example 32". The keyboard moves to the box that needs fixing. "Not yet. You can give again from 14 Jan 2027" gives the date, not only a refusal. A mistyped address shows a "Page not found" screen with two ways out |
| 10. Help and documentation | The questions list, the donor guide, the hint under each form field, the "Can't get in?" card, and the emergency note in the footer |

Screenshots: `HCI-08-home-questions-open.png`, `HCI-16-home-totals-unavailable.png`, `HCI-18-page-not-found.png`, `HCI-22-donor-guide-checks-answered.png`, `HCI-23-donor-guide-error-message.png`.

### Other principles used

| Principle | What it says | How the pages apply it |
| --- | --- | --- |
| Fitts's law | Big, close targets are faster to hit | Every button and menu link is at least 44 pixels tall. The four start cards are clickable over their whole area. On a phone the main button fills the width of the menu |
| Hick's law | More choices mean slower decisions | Two buttons in the headline, five links in the top bar, four start cards. The longer lists are inside sections the visitor chose to read |
| Gestalt: proximity and common region | Things that sit together are read as belonging together | The nine capabilities share one bordered grid. Each role is one card. Related cards share a row |
| Gestalt: continuity | The eye follows lines and arrows | Arrows between donors, blood bank and hospitals, and along the path of a request. A line joins the four steps on wide screens |
| Progressive disclosure | Show the essentials, reveal detail on request | The headline says it in a sentence, the five promises in a line, the sections in full. Questions open one at a time. Records come only after sign-in |
| Serial position effect | The first and last items are remembered best | The main action is in the first screen and again in the last section |
| Response time | Under about 0.1 seconds feels instant | Both tools calculate in the browser, so the answer appears at once with no waiting |
| Credibility | People trust sites that are open about who they are | The demo notice, real totals, specific security facts instead of vague promises, and honest "Coming next" labels |

## Accessibility

The target is WCAG 2.2 level AA, the standard most laws and universities refer to. The table lists what was done and how it was checked. The numbers in brackets are the WCAG success criteria.

| Need | What the pages do | How it was checked |
| --- | --- | --- |
| Works with a keyboard alone (2.1.1, 2.1.2, 2.4.3) | Every link, button and form control can be reached with Tab, in reading order. Nothing traps the keyboard. Escape closes the phone menu and returns to its button | Walked through with the keyboard in a real browser. Automated tests for the menu |
| Skip the repeated top bar (2.4.1) | The first Tab shows a "Skip to content" link | Browser test: first Tab lands on it, Enter moves to the content |
| Focus is always visible (2.4.7, 2.4.11) | A 2 pixel blue ring, white on dark backgrounds, appearing at once. Links to a part of the page stop below the fixed top bar, so the heading is never hidden under it | Browser test of the Tab stops in the first screen and of the dark sections. Measured landing position (about 88 pixels from the top) |
| Screen readers get the structure (1.3.1, 2.4.6, 4.1.2) | Landmarks for the top bar, navigation, main content and footer. One main heading, and headings in order with no skipped levels. Every section is named by its heading. The menu button reports open or closed. The logo link is read as the words it shows, then "home" | axe-core. Automated tests of the heading order on both pages |
| Pictures and icons (1.1.1) | Icons are decoration beside words, and are hidden from screen readers | axe-core. Code review |
| Blood groups are read correctly | Screen readers often skip "+" and "-", so each group also carries its name in words: "O negative" | Automated test finds the option by the name "O negative" |
| Answers are announced (4.1.3) | The result of each tool is in a live region, so it is read out when it appears | Automated tests. axe-core |
| Text contrast (1.4.3) | Body text is at least 4.5 to 1 against its background, large text at least 3 to 1 | Measured for 314 pieces of text in the browser (215 on the home page, 99 in the donor guide), including those on gradients |
| Controls can be told apart (1.4.11) | Form boxes have a border of 4.7 to 1 against white | Calculated from the colour values |
| Not colour alone (1.4.1) | "Coming next" is written out, and planned items carry a clock where finished ones carry a tick. Matching blood groups get a tick and the others are struck through. Results carry an icon and words | Design review |
| Easy to tap (2.5.8) | Buttons, top bar and menu links, and form boxes are at least 44 pixels tall. Footer links are 36. WCAG asks for 24 | axe-core's target size rule passes on both pages, on a laptop and a phone |
| Zoom and small screens (1.4.4, 1.4.10) | No sideways scrolling at 320 pixels wide. At 200% zoom the laptop layout becomes the tablet layout | Measured at 15 widths from 320 to 1920 pixels, on both pages |
| Motion (2.3.3) | Smooth scrolling, the pulsing dot and the card lift are switched off for people who set "reduce motion" on their device | Code review of the motion rules |
| Forms (3.3.1, 3.3.2, 3.3.3) | Every box has a visible label and a hint. An error is written under its box, linked to it for screen readers, and says how to fix it | Automated tests. axe-core |
| Language and titles (3.1.1, 2.4.2) | The pages declare English. Each screen has its own tab title | axe-core. Automated tests of the titles |
| Without JavaScript | A short message explains that the app needs it | Read in the built page |

Screenshots: `HCI-09-home-keyboard-skip-link.png`, `HCI-10-home-keyboard-focus-ring.png`.

## How it looks, and why

**Colour.** One red, `#b91c1c`, is the brand. It is the colour of the subject, and it is dark enough for white text on it to pass contrast (6.5 to 1). Text and lines are cool greys. Two things are deep blue-black: the "PCBB right now" panel and the security section. The change of colour signals that these are facts about the system, not invitations. Green, amber and blue are kept for meaning only: green for yes and done, amber for not yet, blue for links and the focus ring. They are never used as decoration, so they keep their meaning.

**Type.** Two typefaces. Bricolage Grotesque for headings gives the pages a character of their own. Figtree for everything else is plain and easy to read at small sizes. Both are free, and both are served from PCBB's own server, because the site's security policy does not allow loading files from other websites. Body text is 16 pixels or larger. Paragraphs have a maximum width, so a line never runs much past 80 characters, which keeps it comfortable to read.

**Layout.** One column of content, at most 1152 pixels wide, centred. Sections alternate between white, very light grey and one dark band, so the eye can see where one ends. Spacing follows a 4 pixel scale, with far more space between sections than inside them, so each section reads as one block.

**Pictures.** There are no photographs, and no mock-up of a record. The panel beside the headline shows three real totals from the database. It proves a working system is behind the page without showing anything about a person.

**Movement.** Almost none: a soft pulse on the "live" dot, a small lift when the mouse is over a card, and smooth scrolling to a section. All three stop for people who have asked their device to reduce motion.

Screenshots: `HCI-02-home-desktop-first-screen.png`, `HCI-06-home-security.png`.

## Phones, tablets and laptops

The pages were designed for a phone first and widened from there.

| Screen | What changes |
| --- | --- |
| Phone (under 640 pixels) | Everything is in one column. The top bar keeps the short logo, **Sign in** and a menu button. The full name is in the first paragraph, where there is room for it. **Create account** moves into the menu as a full-width button. The path of a request runs downwards. The start cards become a list with the icon beside the text. Step numbers sit beside each step |
| Tablet (640 to 1023 pixels) | Cards go two across. The full name appears under the logo. Both account buttons are in the top bar. The menu button remains for the links to parts of the page |
| Laptop and larger (1024 pixels and up) | The links are in the top bar. The headline and the totals panel sit side by side. Capabilities and roles go three across. The four steps are in a row joined by a line, and the path of a request runs left to right. The two tools sit side by side |

Screenshots: `HCI-11-home-phone-full-page.png`, `HCI-12-home-phone-first-screen.png`, `HCI-13-home-phone-menu-open.png`, `HCI-14-home-tablet.png`, `HCI-24-donor-guide-phone.png`.

## The words

The text was written to these rules:

- Short sentences and everyday words. "Scrambled" is used beside "AES-256", not instead of an explanation.
- Buttons say what happens: "Become a donor", "Explore the platform", "Check". Never "Submit" or "Click here".
- A link's own text says where it goes, so it still makes sense when a screen reader lists the links out of context.
- Numbers come from the system. The age limits, the 84 days and the haemoglobin level are sent by the server, so the pages cannot disagree with what the server enforces.
- Nothing is claimed that is not true today. Every line in "The platform", "Who it is for" and "Run like a production service" was checked against the code and the deployment. On-screen management of staff accounts is planned, so it is marked "Coming next". Stock tracking and hospital requests carried the same label until they were built.
- The name Pakistan Central Blood Bank sounds official, so the pages say plainly, in the first line, in the questions and in the footer, that the organisation is made up, that PCBB is a demo and cannot supply blood, and that anyone who needs blood should go to a hospital. The notice was kept in the second version, in a slimmer form, for that reason.

## Evidence

All figures were measured on 22 December 2026, on a production build of the site served by nginx with the project's own configuration, on a test machine. They are not measurements of the live server.

| Check | Tool | Result |
| --- | --- | --- |
| Accessibility rules | axe-core 4.14.1 in Chromium | 0 violations in 15 states: home at rest, home with every question open, home on a phone, home on a phone with the menu open, home while signed in; donor guide at rest, with both tools answered, with an error shown, on a phone, while signed in; sign in, create account, recover, page not found, donor dashboard |
| Text contrast | Measured in Chromium from the colours actually drawn | 314 pieces of text, all at least 4.5 to 1 (3 to 1 for large text) |
| Laptop quality scores, home | Lighthouse 13.9.1, desktop | Performance 100, Accessibility 100, Best practices 100, the same in three runs |
| Phone quality scores, home | Lighthouse 13.9.1, simulated mid-range phone on a slow connection | Performance 97, Accessibility 100, Best practices 100. 97 is the middle of five runs, which gave 96 to 98 |
| Quality scores, donor guide | Lighthouse 13.9.1, one run each | Laptop 100, 100, 100. Phone 99, 100, 100 |
| Layout stability | Lighthouse | Nothing shifts while the page loads (cumulative layout shift 0) on both pages |
| Loading speed, home | Lighthouse | Main content painted in 0.2 seconds on a laptop, 0.8 seconds on the simulated phone |
| Sideways scrolling | Chromium at 15 widths from 320 to 1920 pixels, both pages | None, and nothing in the top bar overlaps |
| Links inside the page | Chromium | Every link to a part of the page has a part to land on. A link from the donor guide to a part of the home page lands on that part |
| Web tests | Vitest 5 with Testing Library | 84 pass, 44 of them about the two public pages. Those cover both tools' logic, the home page as a visitor and as a signed-in user, that the home page has no form or record on it, the "Coming next" labels, the six roles, the donor guide, the fallback when the totals cannot be loaded, the menu, the heading order, and an axe-core check of each page |
| API tests | Vitest with a real PostgreSQL database | 63 pass. The API did not change in the second version |
| Check of a running copy | The project's smoke test (`infra/prod/smoke-test.sh`) | 16 checks pass, from the security headers to a donor seeing their own record |

The phone performance score moves with how busy the test machine is, which is why it is given as the middle of five runs.

Lighthouse also gives a search engine score of 66. That is on purpose: the pages ask search engines not to list them, because a demo with made-up records should not appear in search results as if it were a real blood bank. Lighthouse counts that request against the score. Lighthouse's experimental "Agentic browsing" category was left out of the runs.

Screenshots: `HCI-19-lighthouse-desktop.png`, `HCI-20-lighthouse-mobile.png`.

## What has not been done

Being open about limits is part of a good report.

- **No test with real people yet.** One person, the project owner, reviewed the first version, and that changed the design. Everything else above is expert review and automated checking. Those find rule breaks. They do not show whether a first-time visitor understands the page. The plan in the next section fixes that.
- **Not tried with a real screen reader.** The structure a screen reader needs is in place and tested, but nobody has listened to the pages with NVDA, JAWS or VoiceOver. Automated tools catch only some accessibility problems.
- **English only.** A real service in Pakistan would need Urdu, which reads right to left and would need its own layout check.
- **One thing is announced, not built.** On-screen management of staff accounts is marked "Coming next".
- **No dark mode.** The pages are designed for a light background. A browser that forces dark colours onto websites will change how they look.

## A usability test you can run

Five people are enough to find most of the serious problems in a small interface (Nielsen and Landauer). Pick people who have not seen PCBB. Give each one the tasks below, one at a time, starting from the home page, and ask them to think aloud. Do not help unless they are stuck for a minute.

**Before the tasks: the five-second test.** Show the first screen for five seconds, then hide it. Ask: "What is this site for?" and "What could you do on it?" Write down the answers word for word.

| # | Task to read out | Counts as done when |
| --- | --- | --- |
| 1 | "You are 30 and gave blood four weeks ago. Can you give blood today? If not, when?" | They open the donor guide and state the date it gives |
| 2 | "Your friend's blood group is A negative. Which groups can receive their blood?" | They answer A-, A+, AB- and AB+ |
| 3 | "You have forgotten your password. Show me where you would go." | They reach the recover screen |
| 4 | "You work at a hospital. How do you get an account, and what can you do with it today?" | They find that the administrator sets it up, and that requesting blood is coming next |
| 5 | "Find out what PCBB does to protect your CNIC number." | They reach "Security and privacy" and can name one safeguard |
| 6 | "Which members of staff can see a donor's full CNIC number?" | They answer blood bank staff and the administrator |
| 7 | "Create a donor account for this person." Give them a made-up citizen from the fake NADRA spreadsheet | They arrive at their record |

For each task write down: done without help, done with help, or not done; the time taken; wrong turns; and anything they said. Afterwards give each person the ten-question System Usability Scale. A score of 68 is average, and above 80 is very good.

Put the results in a table like this in the report:

| Task | Done without help | Average time | Main problem seen | Change made |
| --- | --- | --- | --- | --- |
| 1 | 4 of 5 | 38 s | (example) Did not expect the check on another page | (example) A link to the donor guide added to the headline |

Then fix the worst problems and say what you changed. A design that was tested, found wanting and improved makes a stronger report than one that claims to be perfect.

## How it is built

Notes for the Software Engineering report. The plain-language tour of the code is in [`docs/HOW-IT-WORKS.md`](../HOW-IT-WORKS.md).

**Small parts with one job each.** `pages/Home.tsx` and `pages/DonorGuide.tsx` only put sections in order. Each section is a component in `components/home/`. The frame both pages share (demo notice, top bar, footer) is one component, `PublicShell.tsx`. The logic of the two tools is in `lib/eligibility.ts` and `lib/compatibility.ts`, with no screen code in them, so it can be tested without a browser.

**One home for each fact.** The donation rules live in `app/api/src/lib/rules.ts` and nowhere else. The server sends them to the pages with the totals. The name of the system is in `lib/brand.ts`. The list of page sections is written once (`HOME_SECTIONS`) and used by the top bar, the phone menu and the footer, and a test fails if a menu link points at a section that does not exist. The capabilities and the roles are lists of data (`MODULES` and `WORKSPACES`), each item with a `ready` flag, so marking a feature as built is a one-word change. Blood compatibility is worked out from one rule (the donor must not carry a marker the recipient lacks), not typed in as a table of 64 answers.

**A public address that is safe to leave open.** `GET /api/public/summary` is the only data address that needs no login. It returns three totals and the rules, and nothing about any person. A test checks the exact list of fields, so a later change cannot leak more by accident. The answer is kept for 60 seconds and each visitor is limited to 120 requests a minute, so a flood of visitors cannot become a flood of database queries.

**Nothing private on the public pages.** The home page has no record on it, and a test fails if a form control appears there. The "Can I donate today?" check never sends what is typed, and a test proves that no request is made.

**A quiet session check.** The pages need to know whether the visitor is signed in. `GET /api/auth/session` answers "nobody" as a normal answer instead of an error, so an ordinary visit does not fill the browser console and the server log with failures.

**Safe return after sign-in.** A visitor sent to the sign-in screen is taken back to the page they asked for. Only addresses inside the app are accepted, so a crafted link cannot use the sign-in screen to send someone to another website.

**Fast by construction.** The donor guide and the screens behind the login are downloaded only when first opened, so the home page ships less code. Files with a fingerprint in their name are cached for a year, and the page itself is always rechecked, so a new release reaches everyone at once. The two fonts are requested early so text does not jump when they arrive.

**No outside requests.** Fonts and icons are part of the build. The pages load nothing from any other website, so the strict content security policy did not have to be loosened.

**Checked on every change.** GitHub Actions runs the 84 web tests and 126 API tests on each pull request, and the deployment checks the live home page, the totals and the session address before it reports success.

To change something:

| To change | Edit |
| --- | --- |
| A sentence, a capability, a role or a question | `components/home/sections.tsx` |
| The headline or the totals panel | `components/home/Hero.tsx` |
| The donor guide | `pages/DonorGuide.tsx` |
| The demo notice | `components/home/PublicShell.tsx` |
| The name of the system | `lib/brand.ts`, and the title and description in `app/web/index.html` |
| A "Coming next" label, once the part is built | Set `ready: true` on that item in `MODULES` or `WORKSPACES` in `sections.tsx` |
| A donation rule | `app/api/src/lib/rules.ts`. The pages follow by themselves |
| A colour or typeface | The `@theme` block in `app/web/src/index.css` |
| The links in the top bar | `HOME_SECTIONS` in `components/home/SiteHeader.tsx` |

## Screenshots

The images are in the project's `screenshots` folder, named by the project's `SUBJECT-NN-description.png` rule. The first version's images are in `screenshots/home-v1`.

| File | Shows |
| --- | --- |
| `HCI-01-home-desktop-full-page.png` | The whole home page on a laptop |
| `HCI-02-home-desktop-first-screen.png` | What a visitor sees before scrolling |
| `HCI-03-home-platform.png` | The nine capabilities |
| `HCI-04-home-who-it-is-for.png` | The six roles and what each can do |
| `HCI-05-home-how-it-works.png` | The four steps |
| `HCI-06-home-security.png` | The dark section on security and privacy |
| `HCI-07-home-how-it-is-run.png` | The path of a request, and how the service is run |
| `HCI-08-home-questions-open.png` | The questions list with answers open |
| `HCI-09-home-keyboard-skip-link.png` | The "Skip to content" link after the first Tab |
| `HCI-10-home-keyboard-focus-ring.png` | The focus ring on a button |
| `HCI-11-home-phone-full-page.png` | The whole home page on a phone |
| `HCI-12-home-phone-first-screen.png` | The first screen on a phone |
| `HCI-13-home-phone-menu-open.png` | The phone menu |
| `HCI-14-home-tablet.png` | The home page on a tablet |
| `HCI-15-home-signed-in.png` | The home page for someone who is signed in |
| `HCI-16-home-totals-unavailable.png` | The home page when the totals cannot be loaded |
| `HCI-17-sign-in-with-way-back.png` | The sign-in screen with its link back to the home page |
| `HCI-18-page-not-found.png` | The screen for an address that does not exist |
| `HCI-19-lighthouse-desktop.png` | Lighthouse scores, laptop |
| `HCI-20-lighthouse-mobile.png` | Lighthouse scores, phone |
| `HCI-21-donor-guide-desktop.png` | The whole donor guide on a laptop |
| `HCI-22-donor-guide-checks-answered.png` | Both tools after use |
| `HCI-23-donor-guide-error-message.png` | An error message that says how to fix the problem |
| `HCI-24-donor-guide-phone.png` | The whole donor guide on a phone |
