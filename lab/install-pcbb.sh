#!/usr/bin/env bash
# Installs the normal, unmodified PCBB on the lab's Ubuntu server VM.
#
#   sudo apt-get install -y git
#   sudo git clone https://github.com/ALijatt1149097/pcbb-blood-bank.git /opt/pcbb/app
#   sudo bash /opt/pcbb/app/lab/install-pcbb.sh
#
# It is the same setup script the cloud server uses (infra/prod/setup-server.sh),
# with three choices that fit a lab with no public address:
#   - the site is called pcbb.lab (the firewall's DNS gives that name to this VM)
#   - Caddy makes the HTTPS certificate itself ("tls internal"), because a
#     public certificate authority cannot reach a private lab
#   - nothing from AWS is used
# Then it turns on the VM's own firewall, so that the VM protects itself even
# if the lab firewall in front of it is set up wrongly.
#
# Settings you may change, given as environment variables:
#   LAB_SITE    name of the site in the lab                (default pcbb.lab)
#   ADMIN_NET   network allowed to use SSH on this VM      (default 10.10.40.0/24)
#
# It is safe to run again.

set -euo pipefail

if [[ $EUID -ne 0 ]]; then
  echo "Run this as root: sudo bash $0" >&2
  exit 1
fi

site="${LAB_SITE:-pcbb.lab}"
admin_net="${ADMIN_NET:-10.10.40.0/24}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "== Installing PCBB as https://$site"
# ACME_EMAIL=internal makes the Caddyfile line read "tls internal": Caddy
# becomes its own small certificate authority for the lab.
GITHUB_REPO="${GITHUB_REPO:-ALijatt1149097/pcbb-blood-bank}" \
  SITE_ADDRESS="$site" \
  ACME_EMAIL=internal \
  DEPLOY_MODE=github \
  bash "$here/../infra/prod/setup-server.sh"

echo
echo "== Turning on this VM's own firewall (ufw)"
apt-get install -y -qq ufw >/dev/null
ufw --force reset >/dev/null
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw allow 80/tcp comment 'PCBB: sends people on to HTTPS' >/dev/null
ufw allow 443/tcp comment 'PCBB over HTTPS' >/dev/null
ufw allow from "$admin_net" to any port 22 proto tcp comment 'SSH from the management network only' >/dev/null
ufw logging on >/dev/null
ufw --force enable >/dev/null
ufw status verbose

echo
echo "== Saving the lab certificate authority so the staff PCs can trust it"
# Caddy creates it a few seconds after its first start.
for _ in $(seq 1 20); do
  if docker cp pcbb-caddy-1:/data/caddy/pki/authorities/local/root.crt /opt/pcbb/pcbb-lab-ca.crt 2>/dev/null; then
    break
  fi
  sleep 3
done
if [[ -f /opt/pcbb/pcbb-lab-ca.crt ]]; then
  chmod 644 /opt/pcbb/pcbb-lab-ca.crt
  echo "Saved /opt/pcbb/pcbb-lab-ca.crt. Copy it to each staff PC (see lab/README.md, step 6)."
else
  echo "The certificate is not there yet. Run this again in a minute:" >&2
  echo "  sudo docker cp pcbb-caddy-1:/data/caddy/pki/authorities/local/root.crt /opt/pcbb/pcbb-lab-ca.crt" >&2
fi

echo
echo "Done. From a staff PC open https://$site"
echo "Demo password:  sudo grep SEED_PASSWORD /opt/pcbb/.env"
echo "Check it all:   SMOKE_CURL_OPTS='--cacert /opt/pcbb/pcbb-lab-ca.crt --resolve $site:443:127.0.0.1' \\"
echo "                  /opt/pcbb/app/infra/prod/smoke-test.sh https://$site"
