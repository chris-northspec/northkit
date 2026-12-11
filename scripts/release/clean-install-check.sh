#!/usr/bin/env bash
# The clean-install check for a release (docs/release/README.md, S6-4): two fresh Ubuntu 24.04
# containers, each running its own Docker, each installed from this folder with nothing but the
# README's commands; the first is driven through set-up, two-factor, an import, a check-out and
# an inspection in a browser, backed up with deploy/backup.sh, and the backup restored into the
# second with deploy/restore.sh. Needs Docker on this machine and `pnpm build` done in apps/web.
#
#   bash scripts/release/clean-install-check.sh <share-folder>
#
# The share folder receives the install output (which holds the set-up code), the browser's
# state file (the first administrator's password and two-factor key) and the backup: keep it
# private and delete it afterwards. Nothing in it is printed.
set -euo pipefail
SHARE=${1:?share folder}
REPO=$(cd "$(dirname "$0")/../.." && pwd)
mkdir -p "$SHARE"
cp "$REPO/scripts/release/fresh-ubuntu-install.sh" "$SHARE/inner.sh"
cp "$REPO/scripts/release/backup-to-share.sh" "$SHARE/backup.sh"
export MSYS_NO_PATHCONV=1
win() { if command -v cygpath >/dev/null; then cygpath -m "$1"; else echo "$1"; fi; }

fresh() { # fresh <name> <host port> <mode...>
  local name=$1 port=$2; shift 2
  docker rm -f "nk-clean-$name" >/dev/null 2>&1 || true
  docker volume rm -f "nk-clean-$name-dind" >/dev/null 2>&1 || true
  docker run -d --privileged --name "nk-clean-$name" -p "127.0.0.1:$port:3030" \
    -v "$(win "$REPO"):/src:ro" -v "$(win "$SHARE"):/share" -v "nk-clean-$name-dind:/var/lib/docker" \
    ubuntu:24.04 sleep infinity >/dev/null
  docker exec "nk-clean-$name" bash /share/inner.sh "$name" "$@"
}

echo "== machine A: install from the README"
fresh a 3031 install
echo "== machine A: the first customer's journey in a browser"
(cd "$REPO/apps/web" && RELEASE_URL=http://localhost:3031 RELEASE_MODE=install \
  RELEASE_SETUP_FILE="$(win "$SHARE")/a-install.out" RELEASE_STATE_FILE="$(win "$SHARE")/state.json" \
  pnpm -s exec playwright test --config playwright.release.config.ts)
echo "== machine A: backup"
docker exec nk-clean-a bash /share/backup.sh
DUMP=$(cat "$SHARE/latest-dump.txt")
echo "== machine B: install from the README, then restore the backup"
fresh b 3032 restore "$DUMP"
echo "== machine B: the same people and kit"
(cd "$REPO/apps/web" && RELEASE_URL=http://localhost:3032 RELEASE_MODE=restored \
  RELEASE_STATE_FILE="$(win "$SHARE")/state.json" \
  pnpm -s exec playwright test --config playwright.release.config.ts)
echo "== done. Remove the machines with: docker rm -f nk-clean-a nk-clean-b; docker volume rm nk-clean-a-dind nk-clean-b-dind"
