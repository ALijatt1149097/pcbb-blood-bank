#!/usr/bin/env bash
# Tries the app on a real Android device or emulator, the way a person would:
# install it, open it, look at what is on the screen.
#
#   ci/smoke-test.sh <debug.apk> <release.apk> <folder for screenshots>
#
# It expects:
#   - one device or emulator connected (adb devices)
#   - SERVE_CMD: the command that serves the PCBB website on this computer at
#     port 8080 (see serve-site.mjs). The test switches it off and on again.
#     The debug app must have been built with -PpcbbSiteUrl=http://10.0.2.2:8080
#     (10.0.2.2 is how an emulator reaches the computer it runs on).
#
# The words it looks for ("Sign in", "Password", "Become a donor", "Switch to
# dark mode") come from
# the website's home and sign-in pages. If those pages are reworded, change
# the words here too.
#
# GitHub runs this in .github/workflows/android.yml.
set -euo pipefail

DEBUG_APK="$1"
RELEASE_APK="$2"
OUT="$3"
SERVE_CMD="${SERVE_CMD:?Set SERVE_CMD to the command that serves the website on port 8080}"

DEBUG_ID=io.github.alijatt1149097.pcbb.debug
RELEASE_ID=io.github.alijatt1149097.pcbb.test
ACTIVITY=io.github.alijatt1149097.pcbb.MainActivity
SERVER_PID=""

mkdir -p "$OUT"

STEP=""
say() { STEP="$*"; printf '\n=== %s\n' "$*"; }
# On GitHub the "::error::" line shows the reason on the run's summary page.
fail() {
  local seen
  seen="$(adb shell cat /sdcard/window.xml 2>/dev/null | grep -o 'text="[^"]\{1,60\}"' | head -12 | tr '\n' ' ' || true)"
  printf '\nFAILED: %s\n' "$*" >&2
  echo "::error title=App check failed::Step ${STEP%%.*}: $* | On screen: ${seen:-nothing readable}"
  adb logcat -d -t 300 >"$OUT/logcat-at-failure.txt" 2>/dev/null || true
  exit 1
}

start_site() {
  bash -c "$SERVE_CMD" >"$OUT/site.log" 2>&1 &
  SERVER_PID=$!
  for _ in $(seq 1 30); do
    if curl -fsS -o /dev/null http://localhost:8080/; then return 0; fi
    sleep 1
  done
  fail "the website did not start on port 8080"
}

stop_site() {
  if [ -n "$SERVER_PID" ]; then
    pkill -P "$SERVER_PID" 2>/dev/null || true
    kill "$SERVER_PID" 2>/dev/null || true
    SERVER_PID=""
  fi
  for _ in $(seq 1 10); do
    if ! curl -fsS -o /dev/null http://localhost:8080/ 2>/dev/null; then return 0; fi
    sleep 1
  done
  fail "the website is still answering on port 8080"
}
trap stop_site_quietly EXIT
stop_site_quietly() { [ -n "$SERVER_PID" ] && { pkill -P "$SERVER_PID" 2>/dev/null || true; kill "$SERVER_PID" 2>/dev/null || true; } || true; }

# Everything readable on the screen, including text inside the web page.
screen_text() {
  adb shell uiautomator dump /sdcard/window.xml >/dev/null 2>&1 || true
  adb shell cat /sdcard/window.xml 2>/dev/null || true
}

# Waits until some text is on the screen. wait_for "<text>" <seconds>
wait_for() {
  local wanted="$1" seconds="${2:-60}" text
  for _ in $(seq 1 "$seconds"); do
    text="$(screen_text)"
    if echo "$text" | grep -qiF "$wanted"; then echo "on screen: $wanted"; return 0; fi
    # A slow emulator sometimes puts "<some system app> isn't responding" over
    # everything. That is the emulator, not PCBB: press Wait and carry on.
    if echo "$text" | grep -qF "isn't responding"; then tap "Wait" if-there; fi
    sleep 1
  done
  screen_text >"$OUT/screen-at-failure.xml"
  adb exec-out screencap -p >"$OUT/screen-at-failure.png" || true
  fail "never saw \"$wanted\" on the screen"
}

# Taps the middle of the button or text with this label.
tap() {
  local label="$1" where
  where="$(screen_text | python3 -c '
import re, sys
label = sys.argv[1]
xml = sys.stdin.read()
for node in re.findall(r"<node [^>]*>", xml):
    if "text=\"%s\"" % label in node or "content-desc=\"%s\"" % label in node:
        x1, y1, x2, y2 = map(int, re.search(r"bounds=\"\[(\d+),(\d+)\]\[(\d+),(\d+)\]\"", node).groups())
        print((x1 + x2) // 2, (y1 + y2) // 2)
        break
' "$label")"
  if [ -z "$where" ]; then
    [ "${2:-}" = "if-there" ] && return 0
    fail "nothing to tap called \"$label\""
  fi
  # shellcheck disable=SC2086
  adb shell input tap $where
}

shot() { sleep 2; adb exec-out screencap -p >"$OUT/$1.png"; echo "screenshot: $1.png"; }

running() { adb shell pidof "$1" >/dev/null 2>&1; }

# Looks in the device's crash log. Android writes every crash there with the
# name of the app it happened in ("Process: ..."). A crash in PCBB fails the
# test and its first lines are printed, so the reason can be read on the
# run's page. A crash in one of the emulator's own apps (they are slow and
# do fall over) is printed too, but it is not PCBB's and does not fail the test.
no_crash() {
  local log ours
  log="$(adb logcat -d -s AndroidRuntime:E 2>/dev/null || true)"
  echo "$log" | grep -q "FATAL EXCEPTION" || return 0
  echo "$log" >"$OUT/crash.txt"
  ours="$(echo "$log" | grep -A12 "Process: io.github.alijatt1149097.pcbb" | sed 's/^.*AndroidRuntime: //' | head -13 | tr '\n' ' ' || true)"
  if [ -n "$ours" ]; then
    fail "the app crashed: ${ours:0:700}"
  fi
  echo "note: another app on the emulator crashed, not PCBB:"
  echo "$log" | grep -m3 "Process: " || true
}

adb logcat -c || true

say "0. Let the emulator settle after starting."
adb shell input keyevent KEYCODE_WAKEUP || true
for _ in $(seq 1 30); do
  text="$(screen_text)"
  if echo "$text" | grep -qF "isn't responding"; then tap "Wait" if-there; sleep 5; continue; fi
  [ -n "$text" ] && break
  sleep 2
done

say "1. Install the debug app and open it. It should show the PCBB home page."
start_site
adb install -r "$DEBUG_APK"
adb shell am start -W -n "$DEBUG_ID/$ACTIVITY"
wait_for "Pakistan Central Blood Bank" 120
# "Sign in" is drawn by the site's own program (React), so seeing it proves
# the scripts ran inside the app and not just that a page arrived.
wait_for "Sign in" 60
shot 01-home
running "$DEBUG_ID" || fail "the app is not running"

say "2. The page knows it is inside the app: the browser name it sends carries PCBBAndroid."
grep -q "PCBBAndroid/" "$OUT/site.log" || fail "the web server never saw PCBBAndroid in the browser name"
grep -m1 "PCBBAndroid/" "$OUT/site.log"

say "3. Follow a link, then press Back. Back should return to the home page, not close the app."
tap "Sign in"
wait_for "Password" 30
shot 02-sign-in-page
adb shell input keyevent KEYCODE_BACK
wait_for "Become a donor" 30
running "$DEBUG_ID" || fail "Back closed the app instead of going back one page"

say "4. Switch the server off and open the app again. It should explain, not show a blank page."
stop_site
adb shell am force-stop "$DEBUG_ID"
adb shell am start -W -n "$DEBUG_ID/$ACTIVITY"
wait_for "PCBB is not answering" 60
wait_for "Try again" 5
shot 03-server-off

say "5. Switch the server on and press Try again. PCBB should come back."
start_site
tap "Try again"
wait_for "Pakistan Central Blood Bank" 60
shot 04-back-again

say "6. Turn the phone sideways. The page should still be there."
adb shell settings put system accelerometer_rotation 0
adb shell settings put system user_rotation 1
sleep 3
wait_for "Pakistan Central Blood Bank" 30
shot 05-sideways
adb shell settings put system user_rotation 0
sleep 2
running "$DEBUG_ID" || fail "the app stopped when the phone was turned"
no_crash

say "7. Set the phone to dark. The page should switch to its dark look by itself, and back."
# The sun and moon button names what it would do next, so "Switch to light
# mode" on the screen means the dark look is showing. The sign-in page is
# used because the button is always in view there (on the home page of a
# small phone it is inside the menu).
tap "Sign in"
wait_for "Password" 30
wait_for "Switch to dark mode" 30
adb shell cmd uimode night yes
wait_for "Switch to light mode" 30
shot 06-dark
adb shell cmd uimode night no
wait_for "Switch to dark mode" 30
adb shell input keyevent KEYCODE_BACK
wait_for "Become a donor" 30
running "$DEBUG_ID" || fail "the app stopped when the phone switched between light and dark"
no_crash

say "8. Install the app people will use (https only) and open it."
adb install -r "$RELEASE_APK"
adb shell am start -W -n "$RELEASE_ID/$ACTIVITY"
# It opens the live server. That server is switched off at times to save money,
# so either the site or the app's own "not answering" screen is a pass. A crash
# or a blank screen is not.
for _ in $(seq 1 90); do
  text="$(screen_text)"
  if echo "$text" | grep -qiF "Pakistan Central Blood Bank"; then echo "the live site is showing"; break; fi
  if echo "$text" | grep -qF "Try again"; then echo "the live server is not answering, and the app says so"; break; fi
  sleep 1
done
shot 07-release-build
running "$RELEASE_ID" || fail "the release app is not running"
screen_text | grep -qiE "Pakistan Central Blood Bank|Try again" || fail "the release app shows neither PCBB nor an explanation"
no_crash

say "All checks passed."
