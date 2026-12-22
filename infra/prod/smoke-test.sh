#!/usr/bin/env bash
# A quick end-to-end check that a running PCBB site really works.
#
#   infra/prod/smoke-test.sh https://your-site-address [demo password]
#
# It checks what a visitor would notice first: the site answers, HTTPS and
# the security headers are on, the home page gets its totals, the public
# board of blood appeals can be read and names nobody, data is locked without
# a login, Google sign-in is either off or points back at this very site,
# a made-up person cannot create an account, and (when you give the
# demo password) that signing in, reading donors, a donor's own record, the
# blood stock, hospital requests and appeals work, that one hospital is
# not shown another hospital's requests, that donor rides, thank-you
# gifts and the partner shop till answer to the right people only, that
# donor alerts, the family circle and thalassaemia care plans reach only the
# people they are for, that the desk gets the day's appointments and refuses
# a forged donor card, and that a donor gets their own card and rewards but
# cannot scan anyone else's.
#
# GitHub Actions runs it against a test copy on every change, and against the
# live site after every deploy. Extra curl options can be passed in
# SMOKE_CURL_OPTS (the tests use that to accept a self-made certificate).

set -euo pipefail

base="${1:?Usage: smoke-test.sh <site address, e.g. https://pcbb.example.com> [demo password]}"
base="${base%/}"
password="${2:-}"
jar="$(mktemp)"
trap 'rm -f "$jar"' EXIT

# shellcheck disable=SC2086  # SMOKE_CURL_OPTS is meant to split into words
request() { curl --silent --show-error --max-time 20 ${SMOKE_CURL_OPTS:-} "$@"; }

# check "<what we expect>" <command...>
# Runs the command. Prints "ok" when it succeeds, stops with "FAIL" when not.
check() {
  local what="$1"
  shift
  if "$@"; then
    echo "  ok    $what"
  else
    echo "  FAIL  $what" >&2
    exit 1
  fi
}
contains() { [[ -n "$2" && "$1" == *"$2"* ]]; }
lacks() { [[ -n "$2" && "$1" != *"$2"* ]]; }
same() { [[ "$1" == "$2" ]]; }

# sign_in <email>: signs in and keeps the login cookie in the jar.
sign_in() {
  request --output /dev/null --cookie-jar "$jar" \
    --header 'Content-Type: application/json' \
    --data "{\"email\":\"$1\",\"password\":\"$password\"}" \
    "$base/api/auth/login" || true
}
# status <path>: the HTTP status code the signed-in person gets for a page of the API.
status() { request --cookie "$jar" --output /dev/null --write-out '%{http_code}' "$base$1" || true; }

# scan_card <code>: the HTTP status code the signed-in person gets for looking a donor card up.
scan_card() {
  request --cookie "$jar" --output /dev/null --write-out '%{http_code}' \
    --header 'Content-Type: application/json' --data "{\"code\":\"$1\"}" "$base/api/card/scan" || true
}

echo "Checking $base"

# A site that has just started may need a moment (the very first HTTPS
# certificate can take up to a minute). Wait for it, at most 90 seconds.
for _ in $(seq 1 30); do
  if request --fail --output /dev/null "$base/api/health" 2>/dev/null; then break; fi
  sleep 3
done

body="$(request "$base/api/health" || true)"
check "API is healthy" contains "$body" '"status":"ok"'

body="$(request "$base/" || true)"
check "Web app loads" contains "$body" '<div id="root">'

headers="$(request --head "$base/" | tr '[:upper:]' '[:lower:]' || true)"
for name in x-content-type-options x-frame-options content-security-policy; do
  check "Security header $name is set" contains "$headers" "$name:"
done

if [[ "$base" == https://* ]]; then
  check "HSTS header is set (browsers will insist on HTTPS)" contains "$headers" "strict-transport-security:"
  code="$(request --output /dev/null --write-out '%{http_code}' "http://${base#https://}/" || true)"
  check "http:// redirects to https:// (got $code)" contains "301 307 308" "$code"
fi

# The home page is open to everyone. It shows a few totals and asks whether
# somebody is signed in. Both must answer a visitor, and say nothing more.
body="$(request "$base/api/public/summary" || true)"
check "Home page totals are open to visitors" contains "$body" '"donors":'
body="$(request "$base/api/auth/session" || true)"
check "A visitor is told that nobody is signed in" same "$body" '{"user":null}'

# The board of blood appeals is public too. It may say which blood is needed
# and where, and must not carry who posted an appeal or a phone number.
body="$(request "$base/api/appeals?pageSize=50" || true)"
check "The board of blood appeals is open to visitors" contains "$body" '"items":['
for private in contact phone postedById Enc; do
  check "The public board carries no \"$private\" field" lacks "$body" "$private"
done
# Each appeal has a short link for WhatsApp (/s/<id>) with a title and a
# picture. Checked on the first appeal of the board, when there is one.
appeal_id="$(sed -n 's/.*"items":\[{"id":"\([a-z0-9]*\)".*/\1/p' <<<"$body")"
if [[ -n "$appeal_id" ]]; then
  preview="$(request "$base/s/$appeal_id" || true)"
  check "The short link of an appeal names a picture for WhatsApp" contains "$preview" "/api/share/appeals/$appeal_id/card.png"
  check "The short link carries no script" lacks "$preview" "<script"
  kind="$(request --output /dev/null --write-out '%{content_type}' "$base/api/share/appeals/$appeal_id/card.png" || true)"
  check "The share picture of an appeal is a PNG image (got $kind)" same "$kind" "image/png"
else
  echo "  skip  The board has no appeal, so the share link is not checked"
fi
code="$(request --output /dev/null --write-out '%{http_code}' "$base/api/appeals/cm00000000000000000000000/check" --request POST || true)"
check "Only signed-in blood bank staff can mark an appeal as checked (got $code, want 401)" same "$code" 401
code="$(request --output /dev/null --write-out '%{http_code}' "$base/api/appeals/mine" || true)"
check "A person's own appeals and offers need a login (got $code, want 401)" same "$code" 401
code="$(request --output /dev/null --write-out '%{http_code}' "$base/api/appeals/manage" || true)"
check "The blood bank's overview of appeals needs a login (got $code, want 401)" same "$code" 401

headers="$(request --head "$base/index.html" | tr '[:upper:]' '[:lower:]' || true)"
check "Browsers check for a new version of the app on every visit" contains "$headers" "cache-control: no-cache"

# "Continue with Google" is optional. Switched off, nobody is sent to Google.
# Switched on, people are sent to Google and told to come back to this very
# site: a wrong return address here is the usual reason Google sign-in fails.
body="$(request "$base/api/auth/google" || true)"
check "The site says whether Google sign-in is on" contains "$body" '"enabled":'
where="$(request --output /dev/null --write-out '%{redirect_url}' "$base/api/auth/google/start" || true)"
if contains "$body" '"enabled":true'; then
  check "Google sign-in sends people to Google" contains "$where" "https://accounts.google.com/o/oauth2/v2/auth?"
  # The return address is written into the link in encoded form.
  back="$(printf '%s' "$base/api/auth/google/callback" | sed -e 's/:/%3A/g' -e 's#/#%2F#g')"
  check "Google is told to send people back to $base" contains "$where" "redirect_uri=$back&"
  check "The Google client secret is not in the link" lacks "$where" "secret"
else
  check "Google sign-in is off: nobody is sent to Google" contains "$where" "/login?google=off"
fi
# The API's private way out to Google must not be a way in from the internet.
body="$(request "$base/google/certs" || true)"
check "Google's key list cannot be fetched through this site" lacks "$body" '"keys"'

code="$(request --output /dev/null --write-out '%{http_code}' "$base/api/donors" || true)"
check "Donor data needs a login (got $code, want 401)" same "$code" 401
code="$(request --output /dev/null --write-out '%{http_code}' "$base/api/stock/summary" || true)"
check "Blood stock needs a login (got $code, want 401)" same "$code" 401
code="$(request --output /dev/null --write-out '%{http_code}' "$base/api/requests" || true)"
check "Hospital requests need a login (got $code, want 401)" same "$code" 401
code="$(request --output /dev/null --write-out '%{http_code}' "$base/api/rides" || true)"
check "Donor rides need a login (got $code, want 401)" same "$code" 401
code="$(request --output /dev/null --write-out '%{http_code}' "$base/api/gifts" || true)"
check "Thank-you gifts need a login (got $code, want 401)" same "$code" 401
code="$(request --output /dev/null --write-out '%{http_code}' "$base/api/admin/overview" || true)"
check "The admin control panel needs a login (got $code, want 401)" same "$code" 401
code="$(request --output /dev/null --write-out '%{http_code}' "$base/api/audit" || true)"
check "The activity log needs a login (got $code, want 401)" same "$code" 401
body="$(request "$base/api/public/site" || true)"
check "Visitors are told whether sign-up is open" contains "$body" '"registrationOpen":'
code="$(request --output /dev/null --write-out '%{http_code}' "$base/api/community" || true)"
check "Invites and donation updates need a login (got $code, want 401)" same "$code" 401
# The map, the blood drives and the forecast.
body="$(request "$base/api/map" || true)"
check "The map lists the PCBB centres" contains "$body" '"centres":[{'
check "The map gives visitors levels, not numbers of bags" lacks "$body" '"available":'
body="$(request "$base/api/drives/public" || true)"
check "Coming blood drives are open to visitors" contains "$body" '"items":['
check "The list of drives names no person" lacks "$body" '"fullName"'
code="$(request --output /dev/null --write-out '%{http_code}' "$base/api/forecast" || true)"
check "The forecast is closed to visitors (got $code, want 401)" same "$code" 401

body="$(request "$base/api/leaderboard" || true)"
check "The university leaderboard is open to visitors" contains "$body" '"standings":['
check "The leaderboard lists universities only, never a person" lacks "$body" '"fullName"'
code="$(request --output /dev/null --write-out '%{http_code}' "$base/api/invites/ZZZZZZZZ" || true)"
check "An invite code that does not exist is refused (got $code, want 404)" contains "404 429" "$code"

code="$(request --output /dev/null --write-out '%{http_code}' "$base/api/appointments/availability?centre=LHE" || true)"
check "Appointments need a login (got $code, want 401)" same "$code" 401
code="$(request --output /dev/null --write-out '%{http_code}' "$base/api/card" || true)"
check "A donor card needs a login (got $code, want 401)" same "$code" 401
code="$(request --output /dev/null --write-out '%{http_code}' "$base/api/live/appeals/none" || true)"
check "The live map of a request needs a login (got $code, want 401)" same "$code" 401
headers="$(request --head "$base/" | tr -d '\r' || true)"
check "Only the map pictures may come from another website" contains "$headers" "img-src 'self' data: https://tile.openstreetmap.org;"
check "Only this site may ask for the device's location" contains "$headers" "geolocation=(self)"

# Nobody holds this CNIC. The API has to ask the ID service and then refuse.
# (429 means the guess limit for this CNIC is already reached, which is also a refusal.
# 400 is the refusal of a site with open sign-up: there the name is missing.
# Either way this request must never create an account.)
code="$(request --output /dev/null --write-out '%{http_code}' \
  --header 'Content-Type: application/json' \
  --data '{"cnic":"00000-0000000-0","dateOfBirth":"1990-01-01","cnicIssueDate":"2020-01-01","email":"smoke-test@pcbb.test","password":"river-Stone-2026","phone":"0300-0000000"}' \
  "$base/api/auth/register" || true)"
check "A made-up person with no name cannot create an account (got $code, want 400 or 422)" contains "400 422 429" "$code"

if [[ -n "$password" ]]; then
  cookie="$(request --dump-header - --output /dev/null --cookie-jar "$jar" \
    --header 'Content-Type: application/json' \
    --data "{\"email\":\"bank@pcbb.test\",\"password\":\"$password\"}" \
    "$base/api/auth/login" | tr '[:upper:]' '[:lower:]' | grep '^set-cookie:' || true)"
  check "Sign-in as bank@pcbb.test works" contains "$cookie" "pcbb_session="
  check "Login cookie is hidden from page scripts (HttpOnly)" contains "$cookie" "httponly"
  body="$(request --cookie "$jar" "$base/api/auth/session" || true)"
  check "The app is told who is signed in" contains "$body" '"role":"BANK_STAFF"'
  if [[ "$base" == https://* ]]; then
    check "Login cookie is sent over HTTPS only (Secure)" contains "$cookie" "; secure"
  fi
  body="$(request --cookie "$jar" "$base/api/donors?pageSize=1" || true)"
  check "Donor list returns data" contains "$body" '"items":[{'
  check "Donor list hides the middle of each CNIC" contains "$body" '-*******-'

  # Blood bank staff are not administrators.
  code="$(status /api/admin/users)"
  check "Blood bank staff are refused the admin control panel (got $code, want 403)" same "$code" 403
  code="$(status /api/audit)"
  check "Blood bank staff are refused the activity log (got $code, want 403)" same "$code" 403

  # Blood stock and hospital requests, as the blood bank sees them.
  body="$(request --cookie "$jar" "$base/api/stock/summary" || true)"
  check "Blood stock is counted for every blood group" contains "$body" '"bloodGroup":"O-"'
  body="$(request --cookie "$jar" "$base/api/stock/units?view=available" || true)"
  check "Bags in stock are listed by bag number" contains "$body" '"bagNumber":"PCBB-'
  body="$(request --cookie "$jar" "$base/api/requests?view=all" || true)"
  check "The blood bank sees the requests of every hospital" contains "$body" '"hospital":"Rehman Medical Centre"'

  body="$(request --cookie "$jar" "$base/api/forecast" || true)"
  check "The forecast covers every blood group" contains "$body" '"bloodGroup":"O-"'
  body="$(request --cookie "$jar" "$base/api/map" || true)"
  check "Staff get the number of bags at each centre" contains "$body" '"available":'
  body="$(request --cookie "$jar" "$base/api/appeals/manage?view=all" || true)"
  check "The blood bank sees who posted each appeal" contains "$body" '"postedByName":'
  # Donor rides and thank-you gifts, as the blood bank sees them: every ride,
  # every gift, and never the code that collects a gift.
  body="$(request --cookie "$jar" "$base/api/rides?view=all" || true)"
  check "The blood bank sees donor rides" contains "$body" '"number":"RIDE-'
  body="$(request --cookie "$jar" "$base/api/gifts?view=all" || true)"
  check "The blood bank sees thank-you gifts" contains "$body" '"number":"GIFT-'
  check "The blood bank is not shown gift codes" lacks "$body" 'FRUIT-'
  code="$(status /api/gifts/till)"
  check "The blood bank cannot use a shop till (got $code, want 403)" same "$code" 403
  # Donor alerts and thalassaemia care plans, as the blood bank sees them.
  body="$(request --cookie "$jar" "$base/api/alerts?view=all" || true)"
  check "The blood bank sees the donor alerts" contains "$body" '"number":"ALT-'
  body="$(request --cookie "$jar" "$base/api/care-plans" || true)"
  check "The blood bank sees the thalassaemia care plans" contains "$body" '"number":"PLAN-'
  code="$(status /api/family)"
  check "Blood bank staff cannot open anyone's family circle (got $code, want 403)" same "$code" 403
  # Appointments and donor cards, as the desk of the blood bank sees them.
  body="$(request --cookie "$jar" "$base/api/appointments?centre=LHE" || true)"
  check "The desk gets the day's appointments of a centre" contains "$body" '"counts":{'
  # A code in the right shape but with a made-up signature: it must not open anybody's record.
  code="$(scan_card 'PCBB1.000000000000000000000000.000000000000000000000000')"
  check "The desk refuses a forged donor card (got $code, want 422)" same "$code" 422

  # The demo donor signs in and sees their own donation history, and
  # nothing of the stock or the requests.
  sign_in donor@pcbb.test
  body="$(request --cookie "$jar" "$base/api/account" || true)"
  check "A donor sees their own donation record" contains "$body" '"donations":[{'
  code="$(status /api/stock/summary)"
  check "A donor is refused the blood stock (got $code, want 403)" same "$code" 403
  code="$(status /api/requests)"
  check "A donor is refused the hospital requests (got $code, want 403)" same "$code" 403
  code="$(status /api/forecast)"
  check "A donor is refused the forecast (got $code, want 403)" same "$code" 403
  body="$(request --cookie "$jar" "$base/api/appeals/mine" || true)"
  check "A donor sees their own appeals, offers and requests sent to them" contains "$body" '"openToRequests":'
  code="$(status /api/appeals/manage)"
  check "A donor is refused the blood bank's overview of appeals (got $code, want 403)" same "$code" 403
  body="$(request --cookie "$jar" "$base/api/rides/options" || true)"
  check "A donor is told which free rides they can book" contains "$body" '"partners":[{'
  body="$(request --cookie "$jar" "$base/api/gifts" || true)"
  check "A donor is told where to collect a thank-you gift" contains "$body" '"shops":[{'
  code="$(status /api/gifts/till)"
  check "A donor cannot use a shop till (got $code, want 403)" same "$code" 403
  body="$(request --cookie "$jar" "$base/api/alerts/mine" || true)"
  check "A donor sees the alerts sent to them" contains "$body" '"emergencyAlerts":'
  body="$(request --cookie "$jar" "$base/api/family" || true)"
  check "A donor sees their own family circle" contains "$body" '"members":['
  code="$(status /api/alerts)"
  check "A donor is refused the list of all alerts (got $code, want 403)" same "$code" 403
  code="$(status /api/payments)"
  check "A donor is refused the hospitals' payments (got $code, want 403)" same "$code" 403
  code="$(status /api/care-plans)"
  check "A donor is refused the patients' care plans (got $code, want 403)" same "$code" 403
  body="$(request --cookie "$jar" "$base/api/community" || true)"
  check "A donor gets their invite code" contains "$body" '"invite":{"code":"'
  check "A donor is told when their blood reached a hospital" contains "$body" '"reachedOn":"'
  check "Invited friends are counted, never named" lacks "$body" '"fullName"'

  # The donor's own appointments, card and rewards. The text inside the card's
  # QR code is a card number and a signature, never the CNIC.
  body="$(request --cookie "$jar" "$base/api/appointments/mine" || true)"
  check "A donor sees their own appointments" contains "$body" '"booking":{'
  body="$(request --cookie "$jar" "$base/api/card" || true)"
  check "A donor gets their donor card" contains "$body" '"code":"PCBB1.'
  body="$(request --cookie "$jar" "$base/api/rewards" || true)"
  check "A donor sees their level and badges" contains "$body" '"badges":[{'
  code="$(status '/api/appointments?centre=LHE')"
  check "A donor is refused the appointment list of a centre (got $code, want 403)" same "$code" 403
  code="$(scan_card 'PCBB1.000000000000000000000000.000000000000000000000000')"
  check "A donor cannot scan donor cards (got $code, want 403)" same "$code" 403

  # A hospital sees its own requests and not those of another hospital. It
  # is told how much blood there is, but not about single bags.
  sign_in hospital@pcbb.test
  body="$(request --cookie "$jar" "$base/api/requests?view=all" || true)"
  check "A hospital sees its own requests" contains "$body" '"hospital":"City General Hospital"'
  check "A hospital is not shown another hospital's requests" lacks "$body" 'Rehman Medical Centre'
  code="$(status /api/stock/units)"
  check "A hospital cannot look at single bags (got $code, want 403)" same "$code" 403
  body="$(request --cookie "$jar" "$base/api/care-plans" || true)"
  check "A hospital sees its own thalassaemia patients" contains "$body" '"hospital":"City General Hospital"'
  check "A hospital is not shown another hospital's patients" lacks "$body" 'Rehman Medical Centre'
  check "A hospital is never sent the names of the donors" lacks "$body" '"fullName"'
  code="$(status /api/alerts)"
  check "A hospital is refused the list of donors who were alerted (got $code, want 403)" same "$code" 403

  # The simulated payment. Every hospital sees its own bills and receipts.
  body="$(request --cookie "$jar" "$base/api/payments" || true)"
  check "A hospital sees its processing fees and receipts" contains "$body" '"receipts":{'
  check "A hospital is not shown another hospital's payments" lacks "$body" 'Rehman Medical Centre'
  code="$(status /fake-pay/pay/ps_made_up)"
  check "A made-up payment page does not open (got $code, want 410)" same "$code" 410
  code="$(status /api/payments/webhook)"
  check "The gateway's address for messages is closed to the outside (got $code, want 404)" same "$code" 404
  # One whole payment with the test card. Only where SMOKE_PAY is set (the
  # throwaway copies on GitHub), because it adds a receipt.
  if [[ -n "${SMOKE_PAY:-}" ]]; then
    due="$(sed -n 's/.*"due":\[{"requestId":"\([a-z0-9]*\)".*/\1/p' <<<"$body")"
    check "A delivered request is waiting to be paid" contains "$due" "$due"
    body="$(request --cookie "$jar" --header 'Content-Type: application/json' --data "{\"requestId\":\"$due\"}" "$base/api/payments" || true)"
    payment="$(sed -n 's/.*"paymentId":"\([a-z0-9]*\)".*/\1/p' <<<"$body")"
    page="$(sed -n 's/.*"checkoutPath":"\([^"]*\)".*/\1/p' <<<"$body")"
    check "A hospital can start a payment" contains "$page" '/fake-pay/pay/ps_'
    request --output /dev/null --data-urlencode 'card=4242 4242 4242 4242' --data-urlencode 'expiry=12/40' --data 'cvc=123' "$base$page" || true
    body="$(request --cookie "$jar" "$base/api/payments/$payment" || true)"
    check "The test card pays the fee and gives a receipt" contains "$body" '"receiptNumber":"RCT-'
  fi

  # A partner fruit shop gets its till and nothing else.
  sign_in shop@pcbb.test
  body="$(request --cookie "$jar" "$base/api/gifts/till" || true)"
  check "A partner shop opens its gift till" contains "$body" '"shop":{'
  code="$(status /api/donors)"
  check "A partner shop is refused donor data (got $code, want 403)" same "$code" 403
  code="$(status /api/rides)"
  check "A partner shop is refused donor rides (got $code, want 403)" same "$code" 403
  code="$(status /api/gifts)"
  check "A partner shop is refused the list of gifts (got $code, want 403)" same "$code" 403
else
  echo "  skip  Sign-in checks (no demo password given)"
fi

echo "All checks passed."
