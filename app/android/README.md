# PCBB for Android

The PCBB app for Android phones. It is a real Android app, written in Kotlin, that shows the live PCBB website inside itself. One server, one set of accounts, and every screen of the website is in the app without being built twice.

The full guide, written for beginners, is [docs/ANDROID-APP.md](../../docs/ANDROID-APP.md).

## Install it on a phone

After this is merged to `main`, GitHub builds the app and puts it on the repository's Releases page:

https://github.com/ALijatt1149097/pcbb-blood-bank/releases/download/android-latest/pcbb.apk

Open that link on an Android phone (Android 8 or newer), open the downloaded file, allow the install once, and tap Install.

## Build it yourself

You need Android Studio, or Java 17 or newer with the Android SDK.

```
cd app/android
./gradlew testDebugUnitTest     # the tests, no phone needed
./gradlew assembleDebug         # app/build/outputs/apk/debug/app-debug.apk
./gradlew assembleRelease       # app/build/outputs/apk/release/app-release.apk
```

To point a debug build at a PCBB running on your own computer (`docker compose up`), from the Android emulator:

```
./gradlew installDebug -PpcbbSiteUrl=http://10.0.2.2:8080
```

## Where things are

| File | What it is |
| --- | --- |
| `app/src/main/java/.../MainActivity.kt` | The one screen: the web view, the cover screens, Back, refresh |
| `.../SiteAddress.kt` | What counts as a PCBB server address |
| `.../LinkPolicy.kt` | Which links open inside the app, outside it, or not at all |
| `.../ServerLookup.kt` | Finds the server's current address |
| `.../PageRequests.kt` | Checks what a page asks the app to do (save a file, share) |
| `.../Problem.kt` | The reasons PCBB may not open, each with its own words |
| `app/src/main/res/raw/page_helpers.js` | A small script added to PCBB's pages inside the app |
| `app/src/main/res/values/strings.xml` | Every sentence the app itself shows |
| `app/src/test/` | The tests |
| `ci/smoke-test.sh` | Uses the app on an emulator the way a person would |
| `keys/` | The test signing key, and how to sign a real release |
