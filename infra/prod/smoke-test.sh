#!/usr/bin/env bash
# A quick end-to-end check that a running PCBB site really works.
#
#   infra/prod/smoke-test.sh https://your-site-address [demo password]
#
# It checks what a visitor would notice first: the site answers, HTTPS and
# the security headers are on, data is locked without a login, and (when you
# give the demo password) that signing in and reading donors works.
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
same() { [[ "$1" == "$2" ]]; }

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

code="$(request --output /dev/null --write-out '%{http_code}' "$base/api/donors" || true)"
check "Donor data needs a login (got $code, want 401)" same "$code" 401

if [[ -n "$password" ]]; then
  cookie="$(request --dump-header - --output /dev/null --cookie-jar "$jar" \
    --header 'Content-Type: application/json' \
    --data "{\"email\":\"bank@pcbb.test\",\"password\":\"$password\"}" \
    "$base/api/auth/login" | tr '[:upper:]' '[:lower:]' | grep '^set-cookie:' || true)"
  check "Sign-in as bank@pcbb.test works" contains "$cookie" "pcbb_session="
  check "Login cookie is hidden from page scripts (HttpOnly)" contains "$cookie" "httponly"
  if [[ "$base" == https://* ]]; then
    check "Login cookie is sent over HTTPS only (Secure)" contains "$cookie" "; secure"
  fi
  body="$(request --cookie "$jar" "$base/api/donors?pageSize=1" || true)"
  check "Donor list returns data" contains "$body" '"items":[{'
else
  echo "  skip  Sign-in checks (no demo password given)"
fi

echo "All checks passed."
