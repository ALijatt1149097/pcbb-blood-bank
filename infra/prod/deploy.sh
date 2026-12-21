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
#   2. Downloads the images that GitHub Actions built from that same commit.
#   3. Restarts only the containers that changed and waits until all are healthy.
#   4. On the very first deploy, loads the demo accounts and fake donors.

set -euo pipefail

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

  # Only one deploy at a time.
  exec 9>"$root/deploy.lock"
  if ! flock -n 9; then
    echo "Another deploy is already running." >&2
    exit 1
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

  echo "== Deploying $sha"
  git checkout --quiet --detach "$sha"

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

  # First deploy only: create the demo accounts and 300 fake donors.
  if [[ ! -f "$root/seeded" ]]; then
    echo "== Loading the demo data (first deploy only)"
    compose --profile seed run --rm seed
    touch "$root/seeded"
  fi

  # Free disk space: delete images that no container uses any more.
  docker image prune --all --force >/dev/null

  compose ps
  echo "== Live: version $sha at https://$(grep '^SITE_ADDRESS=' "$env_file" | cut -d= -f2-)"
}

main "$@"
