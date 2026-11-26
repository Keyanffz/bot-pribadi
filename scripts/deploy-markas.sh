#!/usr/bin/env bash
# Jalankan di laptop dari root repo: scripts/deploy-markas.sh   (build di laptop, tidak di VPS)
set -euo pipefail
trap 'echo "GAGAL di baris $LINENO: $BASH_COMMAND" >&2' ERR

HOST=${VPS_HOST:-keyens@38.9.47.250}

cd "$(git rev-parse --show-toplevel)/markas"
npm ci --no-audit --no-fund --loglevel=error
npm test
NEXT_TELEMETRY_DISABLED=1 npm run build
rsync -az --delete out/ "$HOST:/var/www/markas/"
echo "Markas terkirim. Buka https://markas.keynaffz.my.id"
