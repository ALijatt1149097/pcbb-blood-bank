# The PCBB Android app

PCBB has an app for Android phones. This guide explains what it is, how it was built and why, in plain language. It serves all four courses, and each course has its own section.

- [What it is](#what-it-is)
- [Why it is built this way](#why-it-is-built-this-way)
- [Install it](#install-it)
- [What the app adds around the website](#what-the-app-adds-around-the-website)
- [How it finds the server](#how-it-finds-the-server)
- [Software Engineering: structure and tests](#software-engineering-structure-and-tests)
- [Network Security: what protects the person using it](#network-security-what-protects-the-person-using-it)
- [Cloud Computing: the build pipeline](#cloud-computing-the-build-pipeline)
- [HCI: decisions made for the person holding the phone](#hci-decisions-made-for-the-person-holding-the-phone)
- [What it does not do yet](#what-it-does-not-do-yet)
- [Putting it on the Play Store](#putting-it-on-the-play-store)

## What it is

A real Android app, written in **Kotlin** (the usual language for Android). It has an icon, a start-up screen and its own screens for when something goes wrong. In the middle of it is a **WebView**: a browser without the browser's buttons. The WebView shows the live PCBB website.

```
┌───────────── the app (Kotlin) ─────────────┐
│  start-up screen · "cannot connect" screens │
│  Back · pull to refresh · save · share      │
│  ┌───────────── WebView ─────────────────┐  │        ┌──────────────┐
│  │  the PCBB website (React)             │──┼──────▶ │ PCBB server  │
│  │  sign in, register, request blood ... │◀─┼─────── │ (same as web)│
│  └───────────────────────────────────────┘  │        └──────────────┘
└─────────────────────────────────────────────┘
```

So a person who signs in on the app uses the same account, the same rules and the same data as on the website. Nothing is stored twice.

## Why it is built this way

There were three ways to make the app.

| Way | Good | Bad |
| --- | --- | --- |
| **A shell around the live site** (chosen) | Every web screen is in the app at once. One place to fix a bug. Small. | Needs the internet. Phone features (camera, alerts) must be added one by one. |
| The web files packed inside the app | Opens a little faster | The app must be rebuilt and reinstalled for every web change. The server would have to accept requests from "another website", which weakens its sign-in protection. |
| Every screen written again in Kotlin | Feels most like a phone app | More than twenty screens written and tested twice, while the website is still changing every day. |

PCBB is growing fast, with new screens every day. With the chosen design, a feature merged on the website is in everyone's app the next time they open it, with no update to install.

## Install it

The app is not on the Play Store. It is installed from a file, called an **APK**.

1. On an Android phone (Android 8 or newer), open https://github.com/ALijatt1149097/pcbb-blood-bank/releases/download/android-latest/pcbb.apk
2. When the download ends, open the file. Android asks whether your browser may install apps: allow it once.
3. Tap **Install**, then **Open**.

To update, install the newer file over the old one. You stay signed in.

This is a **test build**: see [the signing key](#the-signing-key) below.

## What the app adds around the website

| Feature | What it does | Where |
| --- | --- | --- |
| Start-up screen | The drop and "Opening PCBB…" until the first page is drawn. Never a blank white screen | `MainActivity.showLoading` |
| A screen for each problem | "You are offline", "PCBB is not answering", "PCBB has a problem", "Connection stopped to keep you safe", "The page stopped". Each says what to do | `Problem.kt` |
| Comes back by itself | When the phone is online again, the app tries again without being asked | `MainActivity.watchNetwork` |
| Finds the server | See the next section | `ServerLookup.kt` |
| Only PCBB inside | Any other website opens in the phone's browser | `LinkPolicy.kt` |
| Back | Goes to the previous PCBB page. On the first page it leaves the app | `goBackInPage` |
| Pull down to refresh | As in a phone browser | `activity_main.xml` |
| Save a file | "Download as a file" (the recovery code) opens Android's "save as" screen | `page_helpers.js`, `PageRequests.kt` |
| Share | A page can open the phone's share sheet (WhatsApp, messages, ...) | the same two files |
| Turning the phone | The page is kept. A half-filled form is not lost | `AndroidManifest.xml` |
| Text size and zoom | Text follows the phone's font size setting. Pinch to zoom works | `setUpWeb` |
| Location and camera | A PCBB page can ask where the phone is (the live map) or use the camera (scanning a donor card). Android asks the person first, once | `onGeolocationPermissionsShowPrompt`, `onPermissionRequest` |
| Password managers | Android's autofill works in the sign-in form | built into WebView |

The app tells the website that it is the app: it adds `PCBBAndroid/<version>` to the browser name it sends (the User-Agent). The website uses this to hide things that cannot work inside an app, such as the "Continue with Google" button.

## How it finds the server

The live server is switched off between work sessions to save money. Each time it is created again it gets a **new address** (for example `https://13-238-138-219.sslip.io`). An app with one fixed address would stop working every time.

So the app looks the address up:

```
 Deploy on GitHub succeeds            The app starts
 (the site answered at SITE_URL)      │
        │                             ├─ opens the address it remembers
        ▼                             │
 "Android app" workflow publishes     └─ meanwhile asks GitHub:
 server.json on the Releases page ◀──── "where is PCBB today?"
 { "siteUrl": "https://..." }            new address → remember it, and use it
                                         at once if no page is showing yet
```

It also asks again whenever the server does not answer. The file is read over HTTPS only, and its content must pass the same strict check as any address: `https`, a host, an optional port, and nothing else (`SiteAddress.parse`).

When PCBB gets a fixed domain name, this lookup can be removed.

## Software Engineering: structure and tests

**One screen, small parts.** `MainActivity` is the only screen. It is always in one of three states, `LOADING`, `PAGE` or `PROBLEM`, which makes "what is on screen and why" easy to follow. Every decision that matters is in a small file with no Android code in it:

| Part | Decides | Tests |
| --- | --- | --- |
| `SiteAddress` | What is a valid server address, which address to start with | 9 |
| `LinkPolicy` | In the app, outside, or refused | 4 |
| `ServerLookup` | What a usable lookup answer is | 4 |
| `PageRequests` | What a page may ask for, with safe file names and sizes | 7 |
| `Problem` | Which problem screen fits an error | 3 |

Because those parts are plain Kotlin, their tests run on the build computer in seconds, with no phone: `./gradlew testDebugUnitTest`.

**A test on a real Android system.** `ci/smoke-test.sh` runs on GitHub on an Android emulator and uses the app as a person would:

1. install the app and open it: the home page must appear, drawn by the site's own program
2. the web server must see `PCBBAndroid` in the browser name
3. follow a link, press Back: the home page returns and the app stays open
4. switch the server off and open the app: "PCBB is not answering" must appear
5. switch it on and press **Try again**: PCBB must come back
6. turn the phone sideways: the page must still be there
7. install and open the build people use: it must show PCBB or an explanation, and not crash

**Settings in one place.** Versions of every library are in `gradle/libs.versions.toml`, and Dependabot proposes updates. The server address, lookup address and version number are in `gradle.properties`.

## Network Security: what protects the person using it

| Threat | Defence | Where |
| --- | --- | --- |
| A fake sign-in page shown inside the app, where no address bar reveals it | Only the PCBB server's own pages load inside the app. Same scheme, same host, same port. Everything else goes to the browser | `LinkPolicy.kt` |
| Links that run code or start other apps (`javascript:`, `file:`, `content:`, `intent:`) | Refused. Only a short list is allowed: web, phone, mail, text message, map | `LinkPolicy.kt` |
| Someone on the same Wi-Fi reading or changing traffic | HTTPS only. Plain HTTP is switched off for the whole app | `network_security_config.xml` |
| A certificate added to the phone to listen in | Only the certificate authorities that come with Android are trusted | the same file |
| A bad certificate | The app stops and says so. There is no "continue anyway" | `onReceivedSslError` |
| The pages reading files on the phone | File and content access are off | `setUpWeb` |
| The sign-in copied off the phone | Kept in the app's private storage, in an HttpOnly cookie. Left out of cloud backups and phone-to-phone transfers | `AndroidManifest.xml`, `data_extraction_rules.xml` |
| A page misusing the app | A page can send only two kinds of message (save a file, share). Only pages from the PCBB server can send them. Each is checked for size and shape, file names are made harmless, and the person confirms on a system screen | `PageRequests.kt` |
| A wrong server address reaching the app | It must be a bare `https://host` and comes only from the project's own GitHub page | `SiteAddress.kt`, `ServerLookup.kt` |
| Too many permissions | Internet and "is the phone online" always. Location and camera only when a PCBB page asks and the person agrees; pages from anywhere else are refused, and the microphone is never given. No contacts or files | `AndroidManifest.xml`, `MainActivity` |

The debug build relaxes two of these on purpose, for lab work on your own devices: it allows a plain-HTTP server on your laptop, and it trusts a testing proxy's certificate so you can watch the app's traffic in Burp or mitmproxy. Trying the same against the release build, and seeing it refuse, is a good demonstration.

### The signing key

Android only lets a new version replace an old one when both are signed with the same key. Test builds are signed with a key that is **in this public repository** (`app/android/keys/`). That lets every test build update the last one, but it also means anyone could sign their own app with it. A test build therefore gets a separate app id (`...pcbb.test`) and must not be handed out as the real app. `keys/README.md` explains how to sign a real release with a private key kept in GitHub secrets.

### Known limits

- The app trusts GitHub to say where the server is. Someone who could change this repository's Releases page could send the app to another HTTPS server. A fixed domain name removes this.
- No certificate pinning: the server's certificate changes each time the server is re-created.
- The sign-in lasts 8 hours, as on the website. There is no fingerprint lock on the app yet.

## Cloud Computing: the build pipeline

`.github/workflows/android.yml` runs when anything in `app/android` changes.

| Job | What it does |
| --- | --- |
| **Build and test** | Runs the tests and Android's code check (lint), then builds two apps: a debug one for the emulator and the one people install, with the live server's address built in |
| **Use it on an Android emulator** | Builds the website from the same commit, starts an emulated Pixel phone, runs the seven checks above and keeps screenshots |
| **Publish the app** (main only) | Puts `pcbb.apk` on the Releases page, with its SHA-256, so a phone can download it from one fixed link |
| **Tell the app where the server is** | Runs after every successful **Deploy**. Publishes `server.json` with the address the deploy just checked |

Each build gets a higher version number than the last (the run number), so it installs over the previous one. The publish jobs are the only ones allowed to write to the repository, and only from `main`.

## HCI: decisions made for the person holding the phone

- **Always say what is happening** (visibility of system status). A start-up screen with a spinner, a thin red line while a page loads, and a spinner on pull-to-refresh.
- **Errors in plain words, with a way out** (help people recognise and recover from errors). Each problem has a title that says what happened, one or two sentences on what to do, and one button. Small print under it gives the server name and app version for whoever is helping.
- **Do not make people repeat work.** Turning the phone keeps a half-filled form. When the connection returns, the app retries by itself.
- **Behave like the phone** (consistency). Back goes back. Pull down refreshes. Sharing opens the usual share sheet. Saving opens the usual "save as" screen.
- **Accessibility.** Text follows the phone's font size. Pinch to zoom is allowed. A screen reader announces the cover screens and is kept away from the page hidden behind them. The button is 48dp high. Colours are the site's, which pass contrast checks.
- **Light and dark.** The app starts in the look the phone is set to, and the page inside tells it when a person picks the other one, so the status bar and the app's own screens always match the page. It stops the phone from inventing a dark version by flipping colours, because the website brings one that was designed. See `docs/hci/DARK-MODE.md`.
- **Ready for Urdu.** Every sentence the app shows is in `res/values/strings.xml`. An Urdu version is a second file, `res/values-ur/strings.xml`.

## What it does not do yet

- **Sign in with Google.** Google does not allow its sign-in inside a WebView. The website hides the button in the app. The server already has routes for a native Google sign-in; the app side needs a Google "Android client" registered with the app id and SHA-1 in `keys/README.md`.
- **Notifications** when the app is closed (for emergency alerts). This needs Firebase Cloud Messaging.
- **Location with the app closed.** The live map gets the phone's position only while the app is open on screen.
- **Picking a file to upload**, and the microphone.
- **Downloading a file sent by the server**, and **printing**. Files a page makes itself (the recovery code) do work.
- **Working offline.** The app needs the internet, as the website does.
- It needs Android 8 or newer with an up-to-date "Android System WebView".

## Putting it on the Play Store

1. Open a Google Play developer account (a one-time fee of 25 US dollars).
2. Make a private signing key and add it to GitHub secrets (`keys/README.md`).
3. Build an app bundle: `./gradlew bundleRelease`.
4. Fill in the store listing. Google asks for a privacy policy and for what data the app collects.
5. Give PCBB a fixed domain name first, so the app does not depend on the address lookup.
