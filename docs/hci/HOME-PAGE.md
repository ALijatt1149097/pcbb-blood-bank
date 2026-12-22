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
| Someone who is locked out | Get their login ID or password back | "Can't get in?" beside the last **Sign in** button, and the questions list |
| Blood bank or hospital staff | Sign in. Learn what their side of the system can do, and that staff accounts are not made on the public form | **Sign in**, "One system, three sides", and the question "I work at a hospital or the blood bank" |
| A lecturer, examiner or someone judging the system | Understand what the system does, how it is protected, and that it really runs | Live totals, "One system, three sides", "Security", "Run like a real service" |
| Someone already signed in who returns to `/` | Get back to their work | **Open dashboard** replaces the sign-in buttons |

Signing in and creating an account, the two most common goals, are one click away wherever the visitor is.

## Three versions, and what feedback changed

The home page was redesigned twice, each time after the project owner reviewed the version on the live site. This is worth showing in a report, because design that responds to feedback is the heart of the subject.

**From the first version to the second.**

| The first version | Feedback | The second version |
| --- | --- | --- |
| The headline had a picture of one donor's record beside it | Do not show this on the public page. Keep details for after sign-in | The picture is gone. The home page shows nothing about any one person, real or example. Records are behind the sign-in |
| The page mixed explanation with two working tools | Give a deep overview of the system only | The home page is only an overview. The two tools moved to a page of their own, the donor guide |
| Three short cards described what PCBB does | Make it like a real, live, commercial product | Nine capabilities, a workspace for each of the six roles, a security section and a section on how the service is run |
| Only the short name, PCBB | The name is Pakistan Central Blood Bank | The full name is in the top bar, the headline, the footer and the browser tab |

**From the second version to the third.** The second version answered "give a deep overview" by saying a great deal. The feedback on it was that the site was heavy with text and had too many boxes. The third version keeps the same order of ideas and says each one in a heading and a few words.

| The second version | Feedback | The third version |
| --- | --- | --- |
| 1,286 words on the home page | Text heavy | 371 words in view. Each part is a large heading and a few short lines. The six answers that stay folded away add about 180 more |
| 21 bordered boxes, in grids of up to nine | Too many boxes | No bordered boxes. Parts are told apart by space, large type, thin lines and bands of colour. The only framed things left are the two large panels you press to get in, and the two tools in the donor guide |
| Nine capabilities and six roles, each with a paragraph | | Three sides (donors, blood bank, hospitals), each with one line and three things it can do |
| No picture | | A picture of the eight blood groups as a cluster of drops, drawn in code |
| Three totals in a dark panel | | The same three totals in large type, with no frame |
| Six safeguards and six practices, each with a paragraph | | One CNIC shown three ways, four safeguards named in a line, and four facts about how the system is run, each as one large word |
| Ten parts, 6,959 pixels tall on a laptop | | Seven parts, 4,734 pixels tall |

The word and box counts were made by a script in the browser, on the same laptop-sized screen for both versions. A test now fails if the page grows past 550 words, counting the folded answers too, so it cannot quietly become long again.

Screenshots of the earlier versions are kept in the `screenshots/home-v1` and `screenshots/home-v2` folders, and `HCI-04-home-before-and-after.png` shows the second and third versions side by side.

## The home page from top to bottom

The order follows the questions a newcomer asks, most urgent first: What is this? Is it real? Who is it for? How does it work? Is it safe? Is it well made? Where do I start?

| # | Part | What it is for |
| --- | --- | --- |
| 1 | Demo notice | One dark line saying this is a demo, and that the organisation, people and records are all made up. It comes first so nobody mistakes PCBB for a real blood service |
| 2 | Top bar | Logo with the full name under it. Links to the parts of the page and to the donor guide, **Sign in** and **Create account**. It stays in view while you scroll, and marks the part you are reading |
| 3 | Headline | The full name, "Every drop accounted for." in very large type, one sentence saying what PCBB is, and the two main actions. Beside it, the picture of the eight blood groups. Under it, three totals counted from the database |
| 4 | One system, three sides | Donors, blood bank and hospitals, in the order blood travels. Each has one line, three things it can do, and its own way in |
| 5 | From donor to ward in four steps | Sign up, give blood, tested, delivered. Four stations on one line |
| 6 | Security | The one dark band. One CNIC shown three ways (on the card, in staff lists, and as stored), and four safeguards named in a line |
| 7 | Run like a real service | Four facts in large type: tests, backups, HTTPS, accessibility |
| 8 | Questions | Six common questions. Each answer stays folded away until asked for |
| 9 | The ways in | Two large panels: "Give blood" for donors, "Welcome back" for people who have an account. Someone who is signed in gets one panel that leads to their dashboard |
| 10 | Footer | The full name, one row of links, and an emergency note |

Screenshots: `HCI-01-home-desktop-full-page.png`, `HCI-02-home-desktop-first-screen.png`, `HCI-03-home-platform.png`, `HCI-05-home-how-it-works.png`, `HCI-07-home-how-it-is-run.png`.

## The donor guide from top to bottom

| # | Part | What it is for |
| --- | --- | --- |
| 1 | Demo notice and top bar | The same as on the home page. "Donor guide" is marked as the page you are on |
| 2 | Before you give blood | The four rules as large figures with no frame: age, time between donations, haemoglobin, the size of a usual donation |
| 3 | Two quick checks | "Can I donate today?" and "Who can your blood help?". Both work without an account, and nothing typed leaves the browser. Each sits in a soft grey panel, because a tool is a thing you use, and a frame says where it starts and ends |
| 4 | The ways in, and the footer | The same two panels and footer as the home page |

Screenshots: `HCI-21-donor-guide-desktop.png`, `HCI-22-donor-guide-checks-answered.png`, `HCI-24-donor-guide-phone.png`.

## Usability rules the pages follow

### Nielsen's ten heuristics

Jakob Nielsen's ten heuristics are the most widely used checklist for judging an interface. This table shows what the public pages do for each one.

| Heuristic | On the public pages |
| --- | --- |
| 1. Visibility of system status | The totals show a grey placeholder while loading, then the numbers, or a plain "cannot be loaded" note. A green dot marks them as live. The top bar highlights the part of the page in view, and marks the donor guide when you are on it. A signed-in visitor reads "You are signed in as …". Answers from the two tools appear directly under the control that produced them. Each screen sets its own browser tab title |
| 2. Match between system and the real world | Words people already use: "CNIC", "the date of issue printed on your card", "login ID", "12 weeks (84 days)". The three sides carry the names people use: donors, blood bank, hospitals. Dates are written as `14 Jan 2027`. Blood groups are written as on a donor card. The three groups appear in the order blood really travels |
| 3. User control and freedom | The logo leads home from every public screen, and sign-in, register and recover each have a "Back to the home page" link. Escape closes the phone menu. The browser's Back button works with the links inside the page. Nothing plays or pops up. The only thing that moves by itself is the picture, slowly, and it stays still for people who ask for less motion |
| 4. Consistency and standards | The pages use the same buttons, form fields, colours and type as the screens behind the login, because they are the same components in the code. The two public pages share one frame, so the top bar and footer never change. The main action is always a solid red button and the second action an outlined one. The logo is top left and sign-in top right, where people expect them |
| 5. Error prevention | The page names only what is built, so nobody hunts for a feature that does not exist yet. Staff are told that the public form is not for them before they try it. In the donor guide, the date box does not accept a future date, the age box takes three digits at most, and a blood group is picked from eight buttons, not typed |
| 6. Recognition rather than recall | The top bar, the phone menu and the footer list the same parts in the same order. Each side lists what it can do, so nobody has to work it out. In the donor guide the four rules are at the top of the page, and the chart shows all eight groups at once with the matching ones ticked |
| 7. Flexibility and efficiency of use | A returning user signs in with one click from anywhere. Keyboard users can skip the top bar. Each part has its own address (for example `/#security`), so it can be linked or bookmarked. Signed-in users get **Open dashboard** instead of sign-in buttons |
| 8. Aesthetic and minimalist design | The third version exists because of this heuristic. One accent colour. One idea per part, said in a heading and a few words: 371 words where there were 1,286. No bordered boxes around plain content. The home page has no forms and no records on it. Answers to questions stay folded until wanted. No stock photographs, carousels or pop-ups |
| 9. Help users recognise, diagnose and recover from errors | Messages say what to do, not only what went wrong: "Enter your age in whole years, for example 32". The keyboard moves to the box that needs fixing. "Not yet. You can give again from 14 Jan 2027" gives the date, not only a refusal. A mistyped address shows a "Page not found" screen with two ways out |
| 10. Help and documentation | The questions list, the donor guide, the hint under each form field, the "Can't get in?" link, and the emergency note in the footer |

Screenshots: `HCI-08-home-questions-open.png`, `HCI-16-home-totals-unavailable.png`, `HCI-18-page-not-found.png`, `HCI-22-donor-guide-checks-answered.png`, `HCI-23-donor-guide-error-message.png`.

### Other principles used

| Principle | What it says | How the pages apply it |
| --- | --- | --- |
| Fitts's law | Big, close targets are faster to hit | Every button, menu link and footer link is at least 44 pixels tall. The two ways in at the foot of the page are large panels with a large button each. On a phone the main button fills the width of the menu |
| Hick's law | More choices mean slower decisions | Two buttons in the headline, four links in the top bar, two panels at the end. Longer lists are folded away |
| Gestalt: proximity | Things that sit together are read as belonging together | Groups are made with space, not frames. There is far more room between two parts than inside one, so each part reads as a block without a border drawn around it |
| Gestalt: similarity | Things that look alike are read as the same kind of thing | The three sides share one layout, the four steps another. Every part opens with the same small red label and large heading |
| Gestalt: continuity | The eye follows lines | One line joins the four steps, across the page on a tablet or laptop and down the side on a phone |
| Figure and ground | A change of background separates one thing from another | Three backgrounds do the work that borders did: white, a very light rose for the four steps, and one dark band for security |
| Progressive disclosure | Show the essentials, reveal detail on request | The headline says it in four words, each part in a few lines, the questions on request, the donor tools on their own page, and records only after sign-in |
| Signal to noise | Every element that carries no information makes the rest harder to read | Borders, shadows, repeated icons and paragraphs that restated their heading were removed. What is left is the content |
| Serial position effect | The first and last items are remembered best | The main action is in the first screen and again in the last part |
| Response time | Under about 0.1 seconds feels instant | Both tools calculate in the browser, so the answer appears at once with no waiting |
| Credibility | People trust sites that are open about who they are | The demo notice, real totals, specific security facts instead of vague promises, and nothing mentioned that is not built |

## Accessibility

The target is WCAG 2.2 level AA, the standard most laws and universities refer to. The table lists what was done and how it was checked. The numbers in brackets are the WCAG success criteria.

| Need | What the pages do | How it was checked |
| --- | --- | --- |
| Works with a keyboard alone (2.1.1, 2.1.2, 2.4.3) | Every link, button and form control can be reached with Tab, in reading order. Nothing traps the keyboard. Escape closes the phone menu and returns to its button | Walked through with the keyboard in a real browser. Automated tests for the menu |
| Skip the repeated top bar (2.4.1) | The first Tab shows a "Skip to content" link | Browser test: first Tab lands on it, Enter moves to the content |
| Focus is always visible (2.4.7, 2.4.11) | A 2 pixel blue ring, white on dark backgrounds, appearing at once. Links to a part of the page stop below the fixed top bar, so the heading is never hidden under it | Browser test of the Tab stops in the first screen and of the dark sections. Measured landing position (about 88 pixels from the top) |
| Screen readers get the structure (1.3.1, 2.4.6, 4.1.2) | Landmarks for the top bar, navigation, main content and footer. One main heading, and headings in order with no skipped levels. Every section is named by its heading. The menu button reports open or closed. The logo link is read as the words it shows, then "home" | axe-core. Automated tests of the heading order on both pages |
| Pictures and icons (1.1.1) | The picture and the icons are decoration beside words, and are hidden from screen readers | axe-core. Code review |
| Blood groups are read correctly | Screen readers often skip "+" and "-", so each group also carries its name in words: "O negative" | Automated test finds the option by the name "O negative" |
| Answers are announced (4.1.3) | The result of each tool is in a live region, so it is read out when it appears | Automated tests. axe-core |
| Text contrast (1.4.3) | Body text is at least 4.5 to 1 against its background, large text at least 3 to 1 | Measured for 211 pieces of text in the browser (127 on the home page, 84 in the donor guide), including those on gradients |
| Controls can be told apart (1.4.11) | Form boxes have a border of 4.7 to 1 against white | Calculated from the colour values |
| Not colour alone (1.4.1) | Links inside a sentence are underlined as well as blue. Matching blood groups get a tick and the others are struck through. Results carry an icon and words | Design review |
| Easy to tap (2.5.8) | Buttons, top bar, menu and footer links, and form boxes are at least 44 pixels tall. WCAG asks for 24 | axe-core's target size rule passes on both pages, on a laptop and a phone |
| Zoom and small screens (1.4.4, 1.4.10) | No sideways scrolling at 320 pixels wide. At 200% zoom the laptop layout becomes the tablet layout | Measured at 15 widths from 320 to 1920 pixels, on both pages |
| Motion (2.3.3) | The slow drift of the picture, the pulsing dot and smooth scrolling are switched off for people who set "reduce motion" on their device | Code review of the motion rules, and a browser run with reduced motion set, in which the page did no work at all while idle |
| Forms (3.3.1, 3.3.2, 3.3.3) | Every box has a visible label and a hint. An error is written under its box, linked to it for screen readers, and says how to fix it | Automated tests. axe-core |
| Language and titles (3.1.1, 2.4.2) | The pages declare English. Each screen has its own tab title | axe-core. Automated tests of the titles |
| Without JavaScript | A short message explains that the app needs it | Read in the built page |

Screenshots: `HCI-09-home-keyboard-skip-link.png`, `HCI-10-home-keyboard-focus-ring.png`.

## How it looks, and why

**Colour.** One red, `#b91c1c`, is the brand. It is the colour of the subject, and it is dark enough for white text on it to pass contrast (6.5 to 1). Text and lines are cool greys. Two things are deep blue-black: the security band, and the panel for people who already have an account. The change of colour signals a change of subject. Green, amber and blue are kept for meaning only: green for yes and done, amber for not yet, blue for links and the focus ring. They are never used as decoration, so they keep their meaning.

**Type.** Two typefaces. Bricolage Grotesque for headings gives the pages a character of their own. Figtree for everything else is plain and easy to read at small sizes. Both are free, and both are served from PCBB's own server, because the site's security policy does not allow loading files from other websites. In the third version type does much of the work that boxes did: the headline is up to 84 pixels tall on a laptop, section headings 48, and figures such as the totals 60. Body text is 16 pixels or larger, and no line runs much past 75 characters.

**Layout.** One column of content, at most 1152 pixels wide, centred. There are no bordered boxes around plain content. A part is told from its neighbours by space (about 110 pixels above and below on a laptop), by its background (white, a very light rose, or the one dark band) and, inside a part, by thin lines between columns. Spacing follows a 4 pixel scale.

**Pictures.** One picture: the eight blood groups as a cluster of drops beside the headline. It is drawn in code as shapes, not loaded as an image file, so it is sharp on any screen and adds almost nothing to the download. There are no photographs, and no mock-up of a record. The three totals under the headline are real, counted from the database. They prove a working system is behind the page without showing anything about a person.

**Movement.** Very little: the drops in the picture rise and settle slowly, a soft pulse on the "live" dot, a small nudge of an arrow under the mouse, and smooth scrolling to a part of the page. The picture is three layers that the browser moves without redrawing them, so the movement costs a phone almost nothing. All of it stops for people who have asked their device to reduce motion.

Screenshots: `HCI-02-home-desktop-first-screen.png`, `HCI-06-home-security.png`.

## Phones, tablets and laptops

The pages were designed for a phone first and widened from there.

| Screen | What changes |
| --- | --- |
| Phone (under 640 pixels) | Everything is in one column. The top bar keeps the short logo, **Sign in** and a menu button. **Create account** moves into the menu as a full-width button. The headline's size follows the width of the screen, so its two lines never break. The picture sits under the buttons. The three sides stack, and the four steps run down a line at the side |
| Tablet (640 to 1023 pixels) | The full name appears under the logo, and both account buttons are in the top bar. From 768 pixels the headline and the picture sit side by side, the three sides go three across, and the four steps run across the page. The menu button remains for the links to parts of the page |
| Laptop and larger (1024 pixels and up) | The links are in the top bar. Everything gets larger and gains room. The security heading and the CNIC sit side by side, and the two ways in share a row. In the donor guide the two tools sit side by side |

Screenshots: `HCI-11-home-phone-full-page.png`, `HCI-12-home-phone-first-screen.png`, `HCI-13-home-phone-menu-open.png`, `HCI-14-home-tablet.png`, `HCI-24-donor-guide-phone.png`.

## The words

The text was written to these rules:

- Short sentences and everyday words. "Scrambled" is used beside "AES-256", not instead of an explanation.
- Few words. A heading has to say enough that the line under it can be short, or left out. A sentence that only repeats its heading is cut.
- Buttons say what happens: "Become a donor", "See how it works", "Check". Never "Submit" or "Click here".
- A link's own text says where it goes, so it still makes sense when a screen reader lists the links out of context.
- Numbers come from the system. The age limits, the 84 days and the haemoglobin level are sent by the server, so the pages cannot disagree with what the server enforces.
- Nothing is claimed that is not true today. Every line in "One system, three sides", the four steps and "Run like a real service" was checked against the code and the deployment. On-screen management of staff accounts is planned but not built, so the page does not mention it, and a test fails if it does.
- The name Pakistan Central Blood Bank sounds official, so the pages say plainly, in the first line, in the questions and in the footer, that the organisation is made up, that PCBB is a demo and cannot supply blood, and that anyone who needs blood should go to a hospital. The notice was kept in every version for that reason. It is now one short line.

## Evidence

All figures were measured on 22 December 2026, on a production build of the site served by nginx with the project's own configuration, on a test machine. They are not measurements of the live server.

| Check | Tool | Result |
| --- | --- | --- |
| Accessibility rules | axe-core 4.14.1 in Chromium | 0 violations in 15 states: home at rest, home with every question open, home on a phone, home on a phone with the menu open, home while signed in; donor guide at rest, with both tools answered, with an error shown, on a phone, while signed in; sign in, create account, recover, page not found, donor dashboard |
| Text contrast | Measured in Chromium from the colours actually drawn | 211 pieces of text, all at least 4.5 to 1 (3 to 1 for large text) |
| Words and boxes on the home page | A script in Chromium, on a 1440 pixel screen | 371 words in view and no bordered boxes. The second version had 1,286 words and 21 boxes |
| Laptop quality scores, home | Lighthouse 13.9.1, desktop | Performance 100, Accessibility 100, Best practices 100, the same in two runs |
| Phone quality scores, home | Lighthouse 13.9.1, simulated mid-range phone on a slow connection | Performance 97, Accessibility 100, Best practices 100. Four runs gave 97 three times and 92 once |
| Quality scores, donor guide | Lighthouse 13.9.1, one run each | Laptop 100, 100, 100. Phone 99, 100, 100 |
| Layout stability | Lighthouse | Nothing shifts while the page loads (cumulative layout shift 0) on both pages |
| Loading speed, home | Lighthouse | Main content painted in 0.2 seconds on a laptop, 0.8 seconds on the simulated phone |
| Cost of the moving picture | Chromium with the processor slowed four times, page left idle for 4 seconds | No layout work at all. With "reduce motion" set, the page does nothing while idle |
| Sideways scrolling | Chromium at 15 widths from 320 to 1920 pixels, both pages | None, and nothing in the top bar overlaps |
| Links inside the page | Chromium | Every link to a part of the page has a part to land on. A link from the donor guide to a part of the home page lands on that part |
| Web tests | Vitest 5 with Testing Library | 85 pass, 45 of them about the two public pages. Those cover both tools' logic, the home page as a visitor and as a signed-in user, that the home page has no form or record on it, that it stays short, that it mentions nothing that is not built, the three sides, the four steps, the donor guide, the fallback when the totals cannot be loaded, the menu, the heading order, and an axe-core check of each page |
| API tests | Vitest with a real PostgreSQL database | 126, run by GitHub Actions. The API did not change in the third version |
| Check of a running copy | The project's smoke test (`infra/prod/smoke-test.sh`) | 26 checks pass, from the security headers to a hospital seeing only its own requests |

The phone performance score moves with how busy the test machine is, which is why more than one run is given.

Lighthouse also gives a search engine score of 66. That is on purpose: the pages ask search engines not to list them, because a demo with made-up records should not appear in search results as if it were a real blood bank. Lighthouse counts that request against the score. Lighthouse's experimental "Agentic browsing" category was left out of the runs.

Screenshots: `HCI-19-lighthouse-desktop.png`, `HCI-20-lighthouse-mobile.png`.

## What has not been done

Being open about limits is part of a good report.

- **No test with real people yet.** One person, the project owner, reviewed the first two versions, and that changed the design twice. Everything else above is expert review and automated checking. Those find rule breaks. They do not show whether a first-time visitor understands the page. The plan in the next section fixes that.
- **Not tried with a real screen reader.** The structure a screen reader needs is in place and tested, but nobody has listened to the pages with NVDA, JAWS or VoiceOver. Automated tools catch only some accessibility problems.
- **English only.** A real service in Pakistan would need Urdu, which reads right to left and would need its own layout check.
- **Staff accounts cannot be managed on screen yet.** The administrator sets them up behind the scenes. The home page does not mention such screens.
- **No dark mode.** The pages are designed for a light background. A browser that forces dark colours onto websites will change how they look.

## A usability test you can run

Five people are enough to find most of the serious problems in a small interface (Nielsen and Landauer). Pick people who have not seen PCBB. Give each one the tasks below, one at a time, starting from the home page, and ask them to think aloud. Do not help unless they are stuck for a minute.

**Before the tasks: the five-second test.** Show the first screen for five seconds, then hide it. Ask: "What is this site for?" and "What could you do on it?" Write down the answers word for word.

| # | Task to read out | Counts as done when |
| --- | --- | --- |
| 1 | "You are 30 and gave blood four weeks ago. Can you give blood today? If not, when?" | They open the donor guide and state the date it gives |
| 2 | "Your friend's blood group is A negative. Which groups can receive their blood?" | They answer A-, A+, AB- and AB+ |
| 3 | "You have forgotten your password. Show me where you would go." | They reach the recover screen |
| 4 | "You work at a hospital. How do you get an account, and what can you do with it?" | They find that the administrator sets it up, and that a hospital can request blood and follow it to delivery |
| 5 | "Find out what PCBB does to protect your CNIC number." | They reach "Security" and can name one safeguard |
| 6 | "Who can see a donor's details, and who cannot?" | They open "Who can see my details?" and answer: blood bank staff can, auditors and the lab see the CNIC with its middle hidden, hospitals cannot |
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

**One home for each fact.** The donation rules live in `app/api/src/lib/rules.ts` and nowhere else. The server sends them to the pages with the totals. The name of the system is in `lib/brand.ts`. The list of page sections is written once (`HOME_SECTIONS`) and used by the top bar, the phone menu and the footer, and a test fails if a menu link points at a section that does not exist. The three sides, the four steps and the ways in are lists of data (`SIDES`, `STEPS` and `DOORS`), so adding a line or a way in is a change to a list, not to the layout. Blood compatibility is worked out from one rule (the donor must not carry a marker the recipient lacks), not typed in as a table of 64 answers.

**A public address that is safe to leave open.** `GET /api/public/summary` is the only data address that needs no login. It returns three totals and the rules, and nothing about any person. A test checks the exact list of fields, so a later change cannot leak more by accident. The answer is kept for 60 seconds and each visitor is limited to 120 requests a minute, so a flood of visitors cannot become a flood of database queries.

**Nothing private on the public pages.** The home page has no record on it, and a test fails if a form control appears there. Another test fails if the page grows past 550 words, and a third if it mentions a feature that is not built. The "Can I donate today?" check never sends what is typed, and a test proves that no request is made.

**A quiet session check.** The pages need to know whether the visitor is signed in. `GET /api/auth/session` answers "nobody" as a normal answer instead of an error, so an ordinary visit does not fill the browser console and the server log with failures.

**Safe return after sign-in.** A visitor sent to the sign-in screen is taken back to the page they asked for. Only addresses inside the app are accepted, so a crafted link cannot use the sign-in screen to send someone to another website.

**Fast by construction.** The donor guide and the screens behind the login are downloaded only when first opened, so the home page ships less code. Files with a fingerprint in their name are cached for a year, and the page itself is always rechecked, so a new release reaches everyone at once. The two fonts are requested early so text does not jump when they arrive.

**No outside requests.** Fonts and icons are part of the build, and the picture is drawn in code (`components/home/art.tsx`). The pages load nothing from any other website, so the strict content security policy did not have to be loosened.

**Checked on every change.** GitHub Actions runs the 85 web tests and 126 API tests on each pull request, and the deployment checks the live home page, the totals and the session address before it reports success.

To change something:

| To change | Edit |
| --- | --- |
| A sentence, one of the three sides, a step, a question or a way in | `components/home/sections.tsx` |
| The headline or the totals | `components/home/Hero.tsx` |
| The picture beside the headline | `components/home/art.tsx` |
| The donor guide | `pages/DonorGuide.tsx` |
| The demo notice | `components/home/PublicShell.tsx` |
| The name of the system | `lib/brand.ts`, and the title and description in `app/web/index.html` |
| A donation rule | `app/api/src/lib/rules.ts`. The pages follow by themselves |
| A colour or typeface | The `@theme` block in `app/web/src/index.css` |
| The links in the top bar | `HOME_SECTIONS` in `components/home/SiteHeader.tsx` |

## Screenshots

The images are in the project's `screenshots` folder, named by the project's `SUBJECT-NN-description.png` rule. They show the third version. The first version's images are in `screenshots/home-v1` and the second version's in `screenshots/home-v2`.

| File | Shows |
| --- | --- |
| `HCI-01-home-desktop-full-page.png` | The whole home page on a laptop |
| `HCI-02-home-desktop-first-screen.png` | What a visitor sees before scrolling |
| `HCI-03-home-platform.png` | One system, three sides |
| `HCI-04-home-before-and-after.png` | The second and third versions of the home page side by side |
| `HCI-05-home-how-it-works.png` | The four steps |
| `HCI-06-home-security.png` | The dark band on security |
| `HCI-07-home-how-it-is-run.png` | Four facts about how the service is run |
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
