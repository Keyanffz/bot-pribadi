#!/usr/bin/env bash
# Jalankan di laptop dari root repo: scripts/deploy.sh   (tanpa sudo)
set -euo pipefail
trap 'echo "GAGAL di baris $LINENO: $BASH_COMMAND" >&2' ERR

HOST=${VPS_HOST:-keyens@38.9.47.250}
CODE=/opt/bot-pribadi

cd "$(git rev-parse --show-toplevel)"
[[ -z $(git status --porcelain) ]] || echo "Catatan: ada perubahan yang belum di-commit, ikut terkirim."

rsync -az --delete src config scripts package.json package-lock.json .nvmrc "$HOST:$CODE/"
ssh "$HOST" "set -e; cd $CODE && npm ci --omit=dev --no-audit --no-fund --loglevel=error && date -Is > .deploy"

sleep 5
ssh "$HOST" "systemctl is-active bot-pribadi.service bot-pribadi-9router.service || true;
  journalctl -u bot-pribadi.service -n 10 --no-pager 2>/dev/null || echo '(journal tidak terbaca tanpa grup systemd-journal)'"
