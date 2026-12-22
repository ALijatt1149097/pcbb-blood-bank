#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 24.04 server so that it runs PCBB.
#
# On AWS this runs by itself the first time the server boots (see
# infra/aws/pcbb.yaml). It also works on any other Ubuntu server or VM:
#
#   sudo apt-get install -y git
#   sudo git clone https://github.com/<owner>/pcbb-blood-bank.git /opt/pcbb/app
#   sudo GITHUB_REPO=<owner>/pcbb-blood-bank SITE_ADDRESS=<address> \
#        bash /opt/pcbb/app/infra/prod/setup-server.sh
#
# Settings, given as environment variables:
#   GITHUB_REPO    owner/name of the repository on GitHub            (required)
#   SITE_ADDRESS   address people will type, without https://        (required)
#   ACME_EMAIL     your email for the HTTPS certificate authority    (optional)
#   DEPLOY_MODE    "github" (GitHub Actions starts each deploy) or
#                  "poll" (the server checks for a new version every 5 min)
#   AWS_REGION, LOG_GROUP, BACKUP_BUCKET   AWS extras, all optional
#
# It is safe to run again: steps that are already done are skipped, and
# existing secrets are never replaced.

set -euo pipefail

step() { echo; echo "== $*"; }

main() {
  if [[ $EUID -ne 0 ]]; then
    echo "Run this as root: sudo bash $0" >&2
    exit 1
  fi
  : "${GITHUB_REPO:?Set GITHUB_REPO, for example ALijatt1149097/pcbb-blood-bank}"
  : "${SITE_ADDRESS:?Set SITE_ADDRESS, for example 13-234-5-6.sslip.io}"
  local deploy_mode="${DEPLOY_MODE:-github}"
  local root=/opt/pcbb
  local app="$root/app"
  # Image names must be lower case, whatever the GitHub user name looks like.
  local owner
  owner="$(echo "${GITHUB_REPO%%/*}" | tr '[:upper:]' '[:lower:]')"
  export DEBIAN_FRONTEND=noninteractive

  step "1/7 Installing Docker"
  apt-get update -qq
  apt-get install -y -qq docker.io docker-compose-v2 git curl openssl >/dev/null
  systemctl enable --now docker >/dev/null
  docker --version
  docker compose version

  step "2/7 Adding swap space"
  # Extra "memory" on disk. It keeps a small server alive during short peaks.
  # The smallest server (1 GB of real memory) gets 2 GB, larger ones 1 GB.
  if [[ -z "$(swapon --show)" ]]; then
    swap_gb=1
    if (( $(awk '/^MemTotal:/ {print $2}' /proc/meminfo) < 1500000 )); then
      swap_gb=2
    fi
    fallocate -l "${swap_gb}G" /swapfile
    chmod 600 /swapfile
    mkswap /swapfile >/dev/null
    swapon /swapfile
    echo '/swapfile none swap sw 0 0' >>/etc/fstab
    echo "Added ${swap_gb} GB of swap."
  else
    echo "Swap is already on."
  fi

  step "3/7 Getting the project from GitHub"
  mkdir -p "$root"
  chmod 750 "$root"
  if [[ ! -d "$app/.git" ]]; then
    git clone --quiet "https://github.com/$GITHUB_REPO.git" "$app"
  fi
  git -C "$app" fetch --quiet origin main
  echo "Project is in $app"

  step "4/7 Creating secrets"
  # Random secrets are made here, on the server. They are never in GitHub.
  if [[ ! -f "$root/.env" ]]; then
    (
      umask 077
      cat >"$root/.env" <<ENV
SITE_ADDRESS=$SITE_ADDRESS
ACME_EMAIL=${ACME_EMAIL:-}
IMAGE_PREFIX=ghcr.io/$owner
IMAGE_TAG=latest
DB_PASSWORD=$(openssl rand -hex 24)
JWT_SECRET=$(openssl rand -hex 48)
NADRA_API_KEY=$(openssl rand -hex 24)
SEED_PASSWORD=Pcbb-$(openssl rand -hex 8)
ENV
    )
    echo "Wrote $root/.env (readable by root only)."
    echo "The keys for personal data and for payments are added by deploy.sh in step 7."
  else
    echo "$root/.env already exists. Keeping it."
  fi
  (
    umask 077
    cat >"$root/server.conf" <<CONF
# Non-secret settings for the helper scripts on this server.
AWS_REGION=${AWS_REGION:-}
BACKUP_BUCKET=${BACKUP_BUCKET:-}
CONF
  )

  step "5/7 Cloud extras"
  rm -f "$root/compose.override.yml"
  if [[ -n "${AWS_REGION:-}" ]]; then
    if ! command -v aws >/dev/null; then
      snap install aws-cli --classic >/dev/null && echo "Installed the AWS command line tool."
    fi
    # Keep an encrypted copy of the secrets in AWS Parameter Store. That is
    # also where you look up the demo password, without logging in to the server.
    local name value saved=0
    for name in DB_PASSWORD JWT_SECRET NADRA_API_KEY SEED_PASSWORD; do
      value="$(grep "^$name=" "$root/.env" | cut -d= -f2-)"
      if aws ssm put-parameter --region "$AWS_REGION" --name "/pcbb/prod/$name" \
        --type SecureString --overwrite --value "$value" >/dev/null 2>&1; then
        saved=$((saved + 1))
      fi
    done
    echo "Saved $saved of 4 secrets to Parameter Store under /pcbb/prod/."

    # Send container logs to CloudWatch, but only if that really works here.
    # Otherwise a permissions problem would stop the containers from starting.
    if [[ -n "${LOG_GROUP:-}" ]] && docker run --rm \
      --log-driver awslogs --log-opt "awslogs-region=$AWS_REGION" \
      --log-opt "awslogs-group=$LOG_GROUP" --log-opt "tag=setup-check" \
      caddy:2-alpine caddy version >/dev/null 2>&1; then
      {
        echo "# Made by setup-server.sh: send container logs to CloudWatch Logs."
        echo "x-aws-logs: &aws-logs"
        echo "  driver: awslogs"
        echo "  options:"
        echo "    awslogs-region: $AWS_REGION"
        echo "    awslogs-group: $LOG_GROUP"
        echo '    tag: "{{.Name}}"'
        echo "services:"
        for name in caddy web api fake-nadra db; do
          echo "  $name:"
          echo "    logging: *aws-logs"
        done
      } >"$root/compose.override.yml"
      echo "Container logs will go to CloudWatch log group $LOG_GROUP."
    else
      echo "CloudWatch logging not set up. Logs stay on the server (docker logs)."
    fi
  else
    echo "No cloud provider settings given. Skipping."
  fi

  step "6/7 Scheduling the daily backup"
  cat >/etc/systemd/system/pcbb-backup.service <<UNIT
[Unit]
Description=PCBB database backup
After=docker.service

[Service]
Type=oneshot
ExecStart=$app/infra/prod/backup.sh
UNIT
  cat >/etc/systemd/system/pcbb-backup.timer <<UNIT
[Unit]
Description=Daily PCBB database backup

[Timer]
OnCalendar=*-*-* 21:30:00 UTC
Persistent=true

[Install]
WantedBy=timers.target
UNIT
  if [[ "$deploy_mode" == poll ]]; then
    cat >/etc/systemd/system/pcbb-deploy.service <<UNIT
[Unit]
Description=Deploy the newest PCBB version if there is one
After=docker.service network-online.target

[Service]
Type=oneshot
ExecStart=$app/infra/prod/deploy.sh latest --if-changed
UNIT
    cat >/etc/systemd/system/pcbb-deploy.timer <<UNIT
[Unit]
Description=Check for a new PCBB version every 5 minutes

[Timer]
OnBootSec=2min
OnUnitActiveSec=5min

[Install]
WantedBy=timers.target
UNIT
  fi
  systemctl daemon-reload
  systemctl enable --now pcbb-backup.timer >/dev/null 2>&1
  echo "Backup runs every day at 21:30 UTC (02:30 in Pakistan)."
  if [[ "$deploy_mode" == poll ]]; then
    systemctl enable --now pcbb-deploy.timer >/dev/null 2>&1
    echo "The server checks GitHub for a new version every 5 minutes."
  fi

  step "7/7 First deploy"
  # Also loads the demo data (accounts, 300 fake donors, sample donations).
  "$app/infra/prod/deploy.sh" latest

  echo
  echo "Done. PCBB is live at https://$SITE_ADDRESS"
  echo "The HTTPS certificate can take a minute or two to arrive on the first start."
  echo "Demo password:  sudo grep SEED_PASSWORD $root/.env"
}

main "$@"
