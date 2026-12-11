#!/usr/bin/env bash
# Runs INSIDE a fresh ubuntu:24.04 container (privileged, with /src = the NorthKit folder read-only
# and /share = a folder shared with the host). It does what the README tells a new customer to do,
# and nothing the README does not say, apart from installing Docker itself (the README's prerequisite)
# and copying the folder in.
set -euo pipefail
NAME=${1:?name}
MODE=${2:-install}   # install | restore <dump>
log() { printf '\n[%s] %s\n' "$(date -u +%H:%M:%S)" "$*"; }

log "fresh Ubuntu: $(. /etc/os-release && echo "$PRETTY_NAME")"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq >/dev/null
apt-get install -y -qq ca-certificates curl gnupg iptables >/dev/null
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu noble stable" >/etc/apt/sources.list.d/docker.list
apt-get update -qq >/dev/null
apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
update-alternatives --set iptables /usr/sbin/iptables-legacy >/dev/null 2>&1 || true
dockerd >/var/log/dockerd.log 2>&1 &
for i in $(seq 1 60); do docker info >/dev/null 2>&1 && break; sleep 1; done
docker info >/dev/null 2>&1 || { tail -30 /var/log/dockerd.log; exit 1; }
log "Docker $(docker version --format '{{.Server.Version}}'), Compose $(docker compose version --short)"

# README step 1: copy the folder to the server (a clean copy: no node_modules, no builds, no .env).
mkdir -p /opt/northkit
(cd /src && tar --exclude=./node_modules --exclude='./*/*/node_modules' --exclude='./*/*/.next' --exclude=./dist \
  --exclude='./*/*/test-results' --exclude='./*/*/playwright-report' --exclude=./.git --exclude=./deploy/.env \
  --exclude=./deploy/backups -cf - .) | tar -xf - -C /opt/northkit
cd /opt/northkit
log "copied: $(find . -type f | wc -l) files"

# README step 2: the settings file and the one-time set-up code (kept in /share, never printed here).
if [ "$MODE" = restore ]; then
  # Admin guide, section 8, moving to a new server: the old server's deploy/.env comes across with
  # the backup and goes in before install.sh, which leaves an existing file alone.
  install -m 600 "/share/${3%.dump}.env" deploy/.env
  sh deploy/install.sh >"/share/$NAME-install.out" 2>&1
  grep -q 'already exists' "/share/$NAME-install.out" || { cat "/share/$NAME-install.out"; exit 1; }
  log "deploy/.env copied from the old server, kept by install.sh"
else
  sh deploy/install.sh >"/share/$NAME-install.out" 2>&1
  grep -q 'First-run set-up code' "/share/$NAME-install.out" || { cat "/share/$NAME-install.out"; exit 1; }
  log "deploy/.env written; set-up code saved to /share/$NAME-install.out"
fi
# The one change for a test machine without HTTPS, which the admin guide names in section 1.
sed -i 's/^NORTHKIT_COOKIE_SECURE=.*/NORTHKIT_COOKIE_SECURE=false/' deploy/.env
grep -q '^NORTHKIT_COOKIE_SECURE=false' deploy/.env || echo 'NORTHKIT_COOKIE_SECURE=false' >>deploy/.env

# README step 3: start it.
log "docker compose up -d --build --wait"
start=$(date +%s)
docker compose -f deploy/docker-compose.yml up -d --build --wait >"/share/$NAME-compose.out" 2>&1 || { tail -60 "/share/$NAME-compose.out"; exit 1; }
log "up in $(( $(date +%s) - start )) s"
docker compose -f deploy/docker-compose.yml ps --format '{{.Service}} {{.Status}}'
curl -fsS -o /dev/null -w 'manifest: HTTP %{http_code}\n' http://localhost:3030/manifest.webmanifest

if [ "$MODE" = restore ]; then
  DUMP=${3:?dump}
  log "restore from $DUMP (admin guide, section 8)"
  cp "/share/$DUMP" /opt/northkit/deploy/backups/ 2>/dev/null || { mkdir -p deploy/backups && cp "/share/$DUMP" deploy/backups/; }
  [ -f "/share/${DUMP%.dump}.files.tar.gz" ] && cp "/share/${DUMP%.dump}.files.tar.gz" deploy/backups/
  sh deploy/restore.sh "deploy/backups/$DUMP" --yes
  docker compose -f deploy/docker-compose.yml up -d --wait
  docker compose -f deploy/docker-compose.yml ps --format '{{.Service}} {{.Status}}'
fi
log "ready on port 3030"
