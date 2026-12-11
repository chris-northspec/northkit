#!/usr/bin/env bash
set -euo pipefail
cd /opt/northkit
sh deploy/backup.sh
f=$(ls -t deploy/backups/*.dump | head -1)
cp "$f" /share/; [ -f "${f%.dump}.files.tar.gz" ] && cp "${f%.dump}.files.tar.gz" /share/
# The admin guide (section 8) keeps deploy/.env with the backups: a restore onto another server needs its key.
install -m 600 deploy/.env "/share/$(basename "${f%.dump}").env"
basename "$f" >/share/latest-dump.txt
echo "dump: $(basename "$f") $(wc -c <"$f") bytes"
