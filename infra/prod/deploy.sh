#!/usr/bin/env bash
# Puts one published version of PCBB live on this server.
#
#   sudo /opt/pcbb/app/infra/prod/deploy.sh                 # newest version on main
#   sudo /opt/pcbb/app/infra/prod/deploy.sh <commit id>     # one exact version
#   sudo /opt/pcbb/app/infra/prod/deploy.sh latest --if-changed   # skip if already live
#
# GitHub Actions runs this after every push to main. You can also run it by
# hand, for example to roll back: give it the 40-character id of an older commit.
#
# What it does:
#   1. Gets the commit from GitHub, so the compose file matches the images.
#   2. Adds any secret the new version needs and this server does not have yet,
#      and picks up the optional Google sign-in settings from Parameter Store.
#   3. Downloads the images that GitHub Actions built from that same commit.
#   4. Restarts only the containers that changed and waits until all are healthy.
#   5. Loads the demo data: on the very first deploy, and once more whenever
#      DEMO_DATA_VERSION below is raised.

set -euo pipefail

# Raise this number when app/api/src/seed.ts gains new demo data that servers
# already running should receive too. The next deploy then runs the seed once
# more. The seed only adds what is missing.
#   1: demo accounts and 300 fake donors
#   2: sample donation history, demo donor linked to a citizen
#   3: blood bags for the donations, demo stock, demo hospital requests,
#      a second hospital account
#   4: donors in universities, invited friends and two "reached a hospital"
#      updates for the demo donor
#   5: public appeals for donors, accounts for 30 of the demo donors
#   6: partner fruit shops, two shop accounts, thank-you gifts, donor rides,
#      regular donors, thalassaemia care plans, donor alerts, a family circle
#      for the demo donor, a third hospital account, appointments (two weeks
#      behind and two weeks ahead), the demo donor's visits and donor card,
#      blood drives with sign-ups, four weeks of blood sent to hospitals
#      (what the shortage forecast learns from), five more hospitals, and
#      the stock shared out over the eight centres
#   7: paid processing fees, with receipts, for the requests delivered so far
DEMO_DATA_VERSION=7

# Adds a random secret to the env file when it is not there yet.
#   ensure_secret <env file> <NAME> <number of random bytes>
#
# A newer version of PCBB can need a secret that did not exist when this
# server was set up, such as the keys that encrypt personal data. If the
# cloud's Parameter Store still holds that secret from an earlier server, the
# stored one is used again. That matters for the encryption keys: a backup
# made by the earlier server can only be read with the key it was made with.
ensure_secret() {
  local env_file="$1" name="$2" bytes="$3" value="" origin="made a new one"
  if grep -q "^$name=." "$env_file"; then
    return 0
  fi
  if [[ -n "${AWS_REGION:-}" ]] && command -v aws >/dev/null; then
    value="$(aws ssm get-parameter --region "$AWS_REGION" --name "/pcbb/prod/$name" \
      --with-decryption --query Parameter.Value --output text 2>/dev/null || true)"
  fi
  if [[ "$value" =~ ^[0-9a-f]{$((bytes * 2))}$ ]]; then
    origin="reused the copy in Parameter Store"
  else
    value="$(openssl rand -hex "$bytes")"
    if [[ -n "${AWS_REGION:-}" ]] && command -v aws >/dev/null; then
      if aws ssm put-parameter --region "$AWS_REGION" --name "/pcbb/prod/$name" \
        --type SecureString --value "$value" >/dev/null 2>&1; then
        origin="made a new one and saved a copy in Parameter Store"
      else
        echo "Could not save $name to Parameter Store. Keep a copy of $env_file somewhere safe." >&2
      fi
    fi
  fi
  (
    umask 077
    echo "$name=$value" >>"$env_file"
  )
  echo "Secret $name was missing on this server: $origin."
}

# Copies an optional setting that a person saved in the cloud's Parameter
# Store into the env file, on every deploy.
#   sync_setting <env file> <NAME>
#
# Used for the two "Continue with Google" values, which Google hands out and
# which cannot be made up here. Nothing saved under that name: the env file
# is left as it is. Saved as the word "off": the setting is removed again.
sync_setting() {
  local env_file="$1" name="$2" value=""
  if [[ -z "${AWS_REGION:-}" ]] || ! command -v aws >/dev/null; then
    return 0
  fi
  value="$(aws ssm get-parameter --region "$AWS_REGION" --name "/pcbb/prod/$name" \
    --with-decryption --query Parameter.Value --output text 2>/dev/null || true)"
  if [[ -z "$value" || "$value" == None ]]; then
    return 0
  fi
  # One word of ordinary characters, so that it cannot break the env file.
  if [[ ! "$value" =~ ^[A-Za-z0-9._~+/=-]+$ ]]; then
    echo "Ignoring /pcbb/prod/$name: it holds a space or an unusual character. Paste the value again." >&2
    return 0
  fi
  if [[ "$value" == off ]]; then
    if grep -q "^$name=" "$env_file"; then
      sed -i "/^$name=/d" "$env_file"
      echo "Setting $name was removed (Parameter Store says off)."
    fi
    return 0
  fi
  if grep -Fxq "$name=$value" "$env_file"; then
    return 0
  fi
  (
    umask 077
    sed -i "/^$name=/d" "$env_file"
    echo "$name=$value" >>"$env_file"
  )
  echo "Setting $name was taken from Parameter Store."
}

# Everything is inside a function so that Bash reads the whole file before it
# runs anything. Step 1 replaces this very file on disk.
main() {
  local requested="${1:-latest}"
  local mode="${2:-}"
  local root="${PCBB_ROOT:-/opt/pcbb}"
  local app="$root/app"
  local env_file="$root/.env"

  if [[ ! "$requested" =~ ^(latest|[0-9a-f]{40})$ ]]; then
    echo "Usage: deploy.sh [latest|<40-character commit id>] [--if-changed]" >&2
    exit 2
  fi
  if [[ ! -f "$env_file" ]]; then
    echo "Missing $env_file. Run infra/prod/setup-server.sh first." >&2
    exit 1
  fi

  # Only one deploy at a time. (After the restart further down, the lock is
  # already held, so it is not taken a second time.)
  if [[ -z "${PCBB_DEPLOY_RESTARTED:-}" ]]; then
    exec 9>"$root/deploy.lock"
    if ! flock -n 9; then
      echo "Another deploy is already running." >&2
      exit 1
    fi
  fi

  cd "$app"
  git fetch --quiet origin main
  local sha
  if [[ "$requested" == latest ]]; then
    sha="$(git rev-parse origin/main)"
  else
    sha="$requested"
  fi

  # Only versions that are part of the main branch may go live.
  if ! git merge-base --is-ancestor "$sha" origin/main 2>/dev/null; then
    echo "Commit $sha is not on the main branch. Refusing to deploy it." >&2
    exit 1
  fi

  if [[ "$mode" == "--if-changed" && -f "$root/deployed" && "$(cat "$root/deployed")" == "$sha" ]]; then
    exit 0
  fi

  git checkout --quiet --detach "$sha"

  # The checkout may have brought a newer copy of this script. Start again
  # with that copy, once, so that its newest steps apply to this very deploy.
  if [[ -z "${PCBB_DEPLOY_RESTARTED:-}" ]]; then
    export PCBB_DEPLOY_RESTARTED=1
    exec "$app/infra/prod/deploy.sh" "$@"
  fi
  echo "== Deploying $sha"

  # Non-secret settings of this server, such as the cloud region.
  # shellcheck disable=SC1091
  [[ -f "$root/server.conf" ]] && source "$root/server.conf"
  ensure_secret "$env_file" PII_ENCRYPTION_KEY 32
  ensure_secret "$env_file" PII_INDEX_KEY 32
  ensure_secret "$env_file" PAY_API_KEY 24
  ensure_secret "$env_file" PAY_WEBHOOK_SECRET 32
  # "Continue with Google" is on when both of these are present.
  sync_setting "$env_file" GOOGLE_CLIENT_ID
  sync_setting "$env_file" GOOGLE_CLIENT_SECRET

  export IMAGE_TAG="$sha"
  local files=(-f infra/prod/docker-compose.yml)
  # Optional extra settings that belong to this server only (for example
  # sending logs to the cloud provider). setup-server.sh may create this file.
  if [[ -f "$root/compose.override.yml" ]]; then
    files+=(-f "$root/compose.override.yml")
  fi
  compose() { docker compose --env-file "$env_file" "${files[@]}" "$@"; }

  echo "== Downloading images"
  if ! compose pull --quiet; then
    echo "Could not download the images for $sha." >&2
    echo "Either GitHub Actions has not finished building them yet, or the" >&2
    echo "packages are still private. See docs/cloud/DEPLOYMENT.md." >&2
    exit 1
  fi

  echo "== Starting containers and waiting until they are healthy"
  if ! compose up --detach --wait --wait-timeout 240 --remove-orphans; then
    echo "The new version did not become healthy. Current state and recent logs:" >&2
    compose ps >&2 || true
    compose logs --no-color --tail 40 >&2 || true
    exit 1
  fi

  echo "$sha" >"$root/deployed"

  # Demo data (demo accounts, fake donors, sample donations, blood stock,
  # hospital requests, public appeals, donor rides and thank-you gifts). Loaded on the first deploy, and once more whenever
  # DEMO_DATA_VERSION at the top of this script is raised. The seed only adds
  # what is missing: it never changes or deletes a record that is already
  # there.
  if [[ ! -f "$root/seeded" || "$(cat "$root/seeded")" != "$DEMO_DATA_VERSION" ]]; then
    echo "== Loading the demo data (version $DEMO_DATA_VERSION)"
    compose --profile seed run --rm seed
    echo "$DEMO_DATA_VERSION" >"$root/seeded"
  fi

  # Free disk space: delete images that no container uses any more.
  docker image prune --all --force >/dev/null

  compose ps
  local site
  site="$(grep '^SITE_ADDRESS=' "$env_file" | cut -d= -f2-)"
  if grep -q '^GOOGLE_CLIENT_ID=.' "$env_file" && grep -q '^GOOGLE_CLIENT_SECRET=.' "$env_file"; then
    echo "== Google sign-in: ON. The redirect address registered at Google must be exactly:"
    echo "   https://$site/api/auth/google/callback"
  else
    echo "== Google sign-in: off (no Google client ID and secret on this server)"
  fi
  echo "== Live: version $sha at https://$site"
}

main "$@"
