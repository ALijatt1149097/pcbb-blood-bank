# Light and dark mode

PCBB has two looks: a light one for daytime and a dark one for the evening or a dim room. This page explains how it works, why it was built this way, and how it was checked. It is written for the HCI course, with short notes for the other three.

## What a person sees

- A button with a moon (or a sun) sits in the top bar of every page, next to **Sign in** or **Sign out**. One press switches the whole site. On a small phone the public bar is full, so there the button is the last row of the menu, with its name written out.
- It works the same in English and in Urdu.
- On a first visit nobody has to press anything. The site opens in the look the phone or laptop is already set to.
- The choice is remembered on that browser. The next visit opens the same way.
- The Android app does the same, and colours the area around the page (the status bar at the top, the start-up screen) to match.

## How it decides which look to show

1. If the person picked a look with the button, use that.
2. Otherwise follow the device. If the device switches to dark at sunset, the page switches with it.

The pick is kept in the browser's own storage under the name `pcbb-theme`. It is not sent to the server and not tied to the account, so it works before signing in and says nothing about the person.

## How it is built

| Piece | File | What it does |
|---|---|---|
| The rule above | `app/web/src/lib/theme.ts` | Chooses the look, remembers the pick, follows the device |
| The same rule, run first | `app/web/public/theme.js` | Sets the look before the page is drawn, so a dark page never flashes white |
| The button | `app/web/src/components/ThemeSwitch.tsx` | Sun and moon button, used by both top bars |
| The night colours | `app/web/src/theme-dark.css` | Gives every colour name its night colour |

The idea that keeps it small: screens never name a colour directly. They use names such as `slate-700` (dark grey text) and `slate-50` (the page background). In the dark look the **names keep their jobs and get new colours**: text greys become light, background greys become dark. So all 60 or so screens changed without being edited, and a screen added next month is dark-ready on the day it is written.

Three kinds of things do not flip, and are marked in the code with `on-dark` or `fixed-colours`:

- Bands that are already dark or red, such as the Security band on the home page.
- The donor card and the certificate. They are pictures of paper, a scanner reads the code best as black on white, and they print the same from either look.
- Markers on the map.

## HCI: why these choices

- **User control and freedom (Nielsen 3).** The device setting is only the starting point. One press overrides it, one press goes back.
- **Consistency and standards (Nielsen 4).** Sun and moon are the pictures people know from their phone. The button is in the same place on every page.
- **Recognition, not recall (Nielsen 6).** The picture shows what you will get. Its name says the same in words (“Switch to dark mode”) for screen readers and as a tip under the mouse.
- **Flexibility (Nielsen 7).** People who never look for a setting still get the look their device asked for.
- **Comfort.** A white screen in a dark ward or at night is tiring. Bank and hospital staff on night shifts are real users of a system like this.
- **Not colour alone.** Nothing new depends on colour. Badges such as “Running low” keep their words and icons in both looks.
- **Reduced motion and printing** behave as before. A page printed from the dark look comes out on white paper.

### Contrast (WCAG 2.2 AA)

AA asks for at least 4.5 to 1 for text and 3 to 1 for the outline of a control. The dark look, measured:

| What | Colours | Contrast |
|---|---|---|
| Main text on the page | `#f1f5f9` on `#0b1120` | 17.2 : 1 |
| Main text on a panel | `#f1f5f9` on `#111a2b` | 15.9 : 1 |
| Quiet text on a panel | `#b6c2d2` on `#111a2b` | 9.6 : 1 |
| Quietest text on a raised row | `#94a3b8` on `#18233a` | 6.1 : 1 |
| Link | `#93c5fd` on `#111a2b` | 9.7 : 1 |
| Brand red text | `#fca5a5` on `#111a2b` | 9.2 : 1 |
| White label on a red button | `#ffffff` on `#dc2626` | 4.8 : 1 |
| Red button against the page | `#dc2626` on `#0b1120` | 3.9 : 1 |
| Error message | `#fecaca` on `#2d0c0f` | 12.4 : 1 |
| Success message | `#bbf7d0` on `#0a2415` | 13.6 : 1 |
| Warning message | `#fef3c7` on `#2a1c06` | 14.9 : 1 |
| Information message | `#bfdbfe` on `#0e1d3a` | 11.8 : 1 |
| Outline of a box you type in | `#94a3b8` on `#111a2b` | 6.8 : 1 |
| Keyboard focus ring | `#93c5fd` on `#0b1120` | 10.4 : 1 |

The red of buttons is one step brighter in the dark look. The daytime red on a dark page was only 2.9 to 1, too close to the background.

### How it was checked

- **Every screen, both looks.** A script opened 54 screens as seven kinds of user (visitor, donor, blood bank, hospital, lab, admin, auditor), each at laptop and phone width, in each look: 108 dark and 108 light. The accessibility checker axe found **no contrast failure** in any of them. (22 December 2026, on a local copy with demo data.)
- **By eye.** The same run saved a picture of every screen, and they were looked through for anything a machine misses.
- **Automatic tests.** 11 tests in `app/web/src/lib/theme.test.tsx`: first visit follows the device, a pick wins over the device, the pick is remembered, a nonsense stored value is ignored, and the button is on both the public and the signed-in bar.
- **Limit, said plainly.** axe cannot measure text that sits on a picture or a colour blend (the red glow at the top of the home page). Those spots were checked by eye only.

### Pictures

In `screenshots/` of the project files:

- `HCI-DARK-01-home-dark.png`
- `HCI-DARK-02-home-light-and-dark-side-by-side.png`
- `HCI-DARK-03-home-dark-on-a-phone.png`
- `HCI-DARK-04-donor-dashboard-dark-on-a-phone.png`
- `HCI-DARK-05-blood-stock-dark.png`
- `HCI-DARK-06-sign-in-dark-on-a-phone.png`
- `HCI-DARK-07-donor-card-stays-light-for-scanning.png`
- `HCI-DARK-08-switch-has-keyboard-focus.png`

## Software engineering

- **One place to change.** All night colours are in one file. No screen has its own dark rules, so the two looks cannot drift apart screen by screen.
- **No new library.** About 100 lines of code and one style sheet.
- **A trade-off worth knowing.** “White” has two jobs: a panel's background and the label on a red button. In the dark look the first must turn dark and the second must stay white. So a handful of colour names that have two jobs are split by job (`--pcbb-surface`, `--pcbb-brand-ink`). The top of `theme-dark.css` explains each.

## Network security

- The site's security policy runs only scripts that are files on this site. A script typed straight into the page would be refused. So the piece that picks the look early is its own small file, `theme.js`, and the policy did not have to be loosened.
- The pick is a single word, `light` or `dark`. Anything else found in storage is ignored.
- In the Android app the page tells the app its look with one more kind of message: `{"type":"theme","dark":true}`. The app accepts only a plain yes or no, and all it does with it is change colours (`PageRequests.kt`, with tests).

## Cloud

Nothing new to run or pay for. `theme.js` is one more small file served by the web container, and it is not given a long cache life, so a new version reaches people at once.

## Android app

- The app's theme is now “DayNight”: it starts in the look the phone is set to, and lets the page inside see that setting.
- The page reports its look to the app, because a person may pick the opposite of their phone on the site. The app then colours its own parts to match: the background, the start-up and problem screens, and whether the clock and battery icons are dark or light.
- The on-device test in `app/android/ci/smoke-test.sh` sets the emulator to dark, waits for the page to switch, and sets it back.

## Not built

- The pick does not follow a person from one device to another. It is kept per browser on purpose (see above).
- There is no third choice, “always follow my device”, once a look has been picked. Clearing the site's data brings it back.
- The street map tiles (OpenStreetMap) stay light in both looks.
