#!/usr/bin/env bash
# Dijalankan bot-pribadi-tk@.service sebagai pemilik /var/www/tk. Argumennya dari nama instance unit, bukan dari chat.
# Variabel TK_* hanya dipakai test.
set -euo pipefail
umask 027
export GIT_TERMINAL_PROMPT=0

AKSI=${1:-}
[[ $AKSI == restart || $AKSI == update ]] || { echo "Pakai: $0 restart|update" >&2; exit 2; }
TK=${TK_DIR:-/var/www/tk}
HASIL=${TK_HASIL_DIR:-/var/lib/bot-pribadi-tk}

commit() { git -C "$TK/$1" rev-parse --short HEAD 2>/dev/null || echo "?"; }

ID="$(date +%s)-$$"
MULAI=$(date +%s)
BE_AWAL=$(commit be)
FE_AWAL=$(commit fe)
LANGKAH=""

# Dibaca bot (src/tk.ts). Isinya hanya status, nama langkah, dan commit, tanpa keluaran perintah.
tulis() {
  printf '%s\n' "id=$ID" "status=$1" "mulai=$MULAI" "langkah=$LANGKAH" \
    "be_sebelum=$BE_AWAL" "be_sesudah=$(commit be)" "fe_sebelum=$FE_AWAL" "fe_sesudah=$(commit fe)" >"$HASIL/.$AKSI.tmp"
  mv -f "$HASIL/.$AKSI.tmp" "$HASIL/$AKSI"
}

langkah() {
  LANGKAH=$1
  shift
  echo "== $LANGKAH"
  tulis jalan
  "$@"
}

# Container butuh waktu untuk siap sesudah up, jadi dicoba sampai sekitar satu menit.
cek() {
  local kode=000
  for _ in {1..12}; do
    kode=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$1") || true
    [[ $kode == 200 ]] && return 0
    sleep "${TK_JEDA:-5}"
  done
  echo "$1 menjawab $kode, bukan 200" >&2
  return 1
}

# Satu kunci untuk restart dan update.
exec 9>"$HASIL/.kunci"
if ! flock -n 9; then
  LANGKAH="aksi lain masih berjalan"
  tulis gagal
  exit 1
fi
trap 'if (($? == 0)); then tulis berhasil; else tulis gagal; fi' EXIT
trap 'exit 143' INT TERM

if [[ $AKSI == restart ]]; then
  langkah "folder deploy" cd "$TK/be/deploy"
  langkah "restart container" docker compose restart app queue scheduler fe
else
  langkah "backup" "$HOME/bin/backup-tkta8.sh"
  langkah "git pull be" git -C "$TK/be" pull --ff-only
  langkah "git pull fe" git -C "$TK/fe" pull --ff-only
  langkah "folder deploy" cd "$TK/be/deploy"
  langkah "docker compose build" docker compose build
  langkah "docker compose up" docker compose up -d
  langkah "migrate" docker compose exec -T app php artisan migrate --force
  langkah "cek api" cek https://api.tarbiyathulathfal8.cloud/api/v1/health
  langkah "cek situs" cek https://tarbiyathulathfal8.cloud
fi
