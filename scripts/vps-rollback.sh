#!/usr/bin/env bash
# Jalankan di VPS: sudo bash vps-rollback.sh
# Mematikan dan melepas semua unit bot-pribadi. Data, config, kode, dan user keybot TIDAK dihapus.
set -euo pipefail
trap 'echo "GAGAL di baris $LINENO: $BASH_COMMAND" >&2' ERR

[[ $EUID -eq 0 ]] || { echo "Jalankan dengan sudo." >&2; exit 1; }

UNITS=(bot-pribadi.service bot-pribadi-9router.service bot-pribadi-restart.path
  bot-pribadi-restart.service bot-pribadi-backup.timer bot-pribadi-backup.service)

for u in "${UNITS[@]}"; do
  systemctl disable --now "$u" 2>/dev/null || true
  rm -f "/etc/systemd/system/$u"
done
systemctl daemon-reload
systemctl reset-failed 2>/dev/null || true

echo "Unit dilepas. Sisa yang sengaja dibiarkan:"
echo "  /var/lib/keybot (data, backup, 9router), /etc/bot-pribadi (env), /opt/bot-pribadi (kode), user keybot"
echo "Untuk menghapus total, lihat bagian Rollback di README (jalankan manual, tidak bisa dibatalkan)."
free -h
