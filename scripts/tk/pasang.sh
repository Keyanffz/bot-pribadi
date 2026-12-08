#!/usr/bin/env bash
# Di VPS, sesudah kode di-deploy (aman diulang):
#   sudo bash /opt/bot-pribadi/scripts/tk/pasang.sh
#   sudo bash /opt/bot-pribadi/scripts/tk/pasang.sh lepas
set -euo pipefail
trap 'echo "GAGAL di baris $LINENO: $BASH_COMMAND" >&2' ERR

PEMILIK=keynafz
BOT=keybot
AKSI_DIR=/var/lib/keybot/aksi
HASIL=/var/lib/bot-pribadi-tk
LIB=/usr/local/lib/bot-pribadi
UNIT_DIR=/etc/systemd/system
SUMBER=$(dirname "$(readlink -f "$0")")
PANTAU=(bot-pribadi-tk@restart.path bot-pribadi-tk@update.path bot-pribadi-tk@update-be.path bot-pribadi-tk@update-fe.path)

[[ $EUID -eq 0 ]] || { echo "Jalankan dengan sudo." >&2; exit 1; }
if systemctl list-units --no-legend --state=activating 'bot-pribadi-tk@*.service' | grep -q .; then
  echo "Aksi TK sedang berjalan, tunggu selesai." >&2
  exit 1
fi

# /var/lib/keybot milik bot, jadi isinya disentuh sebagai bot, bukan root.
buang_penanda() { runuser -u "$BOT" -- rm -f "$AKSI_DIR"/{restart,update,update-be,update-fe}-tk; }

if [[ ${1:-} == lepas ]]; then
  systemctl disable --now "${PANTAU[@]}" || true
  buang_penanda
  runuser -u "$BOT" -- rmdir --ignore-fail-on-non-empty "$AKSI_DIR" 2>/dev/null || true
  rm -f "$UNIT_DIR/bot-pribadi-tk@.path" "$UNIT_DIR/bot-pribadi-tk@.service" "$LIB/tk-aksi.sh"
  rmdir --ignore-fail-on-non-empty "$LIB" 2>/dev/null || true
  rm -rf "$HASIL"
  systemctl daemon-reload
  echo "Aksi TK dilepas."
  exit 0
fi
[[ -z ${1:-} ]] || { echo "Pakai: $0 [lepas]" >&2; exit 1; }

echo "== cek syarat"
id "$BOT" >/dev/null
id -nG "$PEMILIK" | grep -qw docker || { echo "$PEMILIK tidak di grup docker." >&2; exit 1; }
for p in git curl flock docker runuser; do command -v "$p" >/dev/null || { echo "$p tidak ada." >&2; exit 1; }; done
[[ -d /var/www/tk/be/deploy && -d /var/www/tk/be/.git && -d /var/www/tk/fe/.git ]] || { echo "/var/www/tk belum lengkap." >&2; exit 1; }
BACKUP=$(getent passwd "$PEMILIK" | cut -d: -f6)/bin/backup-tkta8.sh
[[ -x $BACKUP ]] || { echo "$BACKUP tidak ada atau tidak bisa dijalankan." >&2; exit 1; }
# Tanpa ini, dump yang gagal tetap keluar 0 dan update jalan tanpa backup.
grep -qx 'set -euo pipefail' "$BACKUP" || { echo "$BACKUP harus memakai baris 'set -euo pipefail'." >&2; exit 1; }

echo "== skrip dan folder"
install -d -o root -g root -m 755 "$LIB"
install -o root -g root -m 755 "$SUMBER/aksi.sh" "$LIB/tk-aksi.sh"
runuser -u "$BOT" -- mkdir -p -m 700 "$AKSI_DIR"
buang_penanda
install -d -o "$PEMILIK" -g "$BOT" -m 2750 "$HASIL"
runuser -u "$PEMILIK" -- bash -c "umask 027; : >'$HASIL/.cek'"
runuser -u "$BOT" -- test -r "$HASIL/.cek" || { echo "$BOT tidak bisa membaca hasil di $HASIL." >&2; exit 1; }
rm -f "$HASIL/.cek"

echo "== unit systemd"
install -o root -g root -m 644 "$SUMBER/bot-pribadi-tk@.path" "$SUMBER/bot-pribadi-tk@.service" "$UNIT_DIR/"
systemctl daemon-reload
systemctl enable --now "${PANTAU[@]}"
systemctl is-active "${PANTAU[@]}"
echo "Selesai. Coba /restart tk di Telegram."
