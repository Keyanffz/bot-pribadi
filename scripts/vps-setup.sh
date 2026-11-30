#!/usr/bin/env bash
# Jalankan di VPS: sudo bash vps-setup.sh   (aman diulang; rollback: sudo bash vps-rollback.sh)
set -euo pipefail
trap 'echo "GAGAL di baris $LINENO: $BASH_COMMAND" >&2' ERR

NINE_ROUTER_VERSION=0.5.123
BOT_USER=keybot
DATA=/var/lib/keybot
CODE=/opt/bot-pribadi
ETC=/etc/bot-pribadi
UNIT_DIR=/etc/systemd/system
STAMP=$(date +%Y%m%d)
DEPLOYER=${SUDO_USER:-}

[[ $EUID -eq 0 ]] || { echo "Jalankan dengan sudo." >&2; exit 1; }
[[ -n $DEPLOYER && $DEPLOYER != root ]] || { echo "Jalankan lewat sudo dari user biasa (mis. keyens)." >&2; exit 1; }
command -v node >/dev/null && command -v npm >/dev/null || { echo "node/npm tidak ada." >&2; exit 1; }
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)' || { echo "Butuh Node 24+." >&2; exit 1; }
# 9router butuh ffmpeg untuk transkrip pesan suara (Codex Transcription).
command -v ffmpeg >/dev/null || apt-get install -y --no-install-recommends ffmpeg
command -v pdftoppm >/dev/null || apt-get install -y --no-install-recommends poppler-utils
# Radar mencari di X/Threads lewat Chromium versi headless (playwright-core memakai /usr/bin/chromium-headless-shell).
command -v chromium-headless-shell >/dev/null || apt-get install -y --no-install-recommends chromium-headless-shell
if ss -ltnH 'sport = :20128' | grep -v '127.0.0.1:20128' | grep -q .; then
  echo "Port 20128 sudah dipakai proses lain:" >&2; ss -ltnp 'sport = :20128' >&2; exit 1
fi

echo "== RAM sebelum"; free -h

echo "== user $BOT_USER"
if ! id "$BOT_USER" >/dev/null 2>&1; then
  useradd --system --home-dir "$DATA" --create-home --shell /usr/sbin/nologin "$BOT_USER"
fi
chown "$BOT_USER:$BOT_USER" "$DATA"
chmod 700 "$DATA"
install -d -o "$BOT_USER" -g "$BOT_USER" -m 700 "$DATA/backup"

echo "== folder kode $CODE (milik $DEPLOYER)"
install -d -o "$DEPLOYER" -g "$DEPLOYER" -m 755 "$CODE"

echo "== config $ETC"
install -d -o root -g "$BOT_USER" -m 750 "$ETC"
acak() { head -c 32 /dev/urandom | base64 | tr -d '/+=' | head -c 40; }
TEMPLATE="TELEGRAM_TOKEN=
TELEGRAM_OWNER_CHAT_ID=
AI_BASE_URL=http://127.0.0.1:20128/v1
AI_MODEL=gpt
AI_MODEL_RADAR=gpt
AI_KEY_CHAT=
AI_KEY_KEUANGAN=
AI_KEY_JADWAL=
AI_KEY_LOGBOOK=
AI_KEY_RADAR=
BATAS_TOKEN_CHAT=200000
BATAS_TOKEN_KEUANGAN=50000
BATAS_TOKEN_JADWAL=50000
BATAS_TOKEN_LOGBOOK=100000
BATAS_TOKEN_RADAR=150000
JATAH_GEMINI_HARIAN=1000000
DB_PATH=$DATA/bot.sqlite
DATA_DIR=$DATA
NINE_ROUTER_DB=$DATA/.9router/db/data.sqlite
BACKUP_DIR=$DATA/backup
HTTP_PORT=20130
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REFRESH_TOKEN=
LOGBOOK_SHEET_ID=
LOGBOOK_SHEET_TAB=
LOGBOOK_MULAI=
JEJAK_TOKEN=__ACAK__
LAPOR_TOKEN=__ACAK__
GITHUB_USER=
GITHUB_TOKEN=
REDDIT_CLIENT_ID=
REDDIT_CLIENT_SECRET=
WA_AKTIF=0
WA_NOMOR_PEMILIK=
WA_NOMOR_BOT="
if [[ ! -f $ETC/bot.env ]]; then
  install -o root -g "$BOT_USER" -m 640 /dev/null "$ETC/bot.env"
  echo "   bot.env dibuat. Isi dengan: sudo -e $ETC/bot.env"
fi
while IFS= read -r baris; do
  kunci=${baris%%=*}
  grep -q "^$kunci=" "$ETC/bot.env" && continue
  if [[ $baris == *=__ACAK__ ]]; then
    nilai=$(acak)
    printf '%s=%s\n' "$kunci" "$nilai" >> "$ETC/bot.env"
    echo "   $kunci dibuat (tampil sekali ini, simpan di password manager): $nilai"
  else
    printf '%s\n' "$baris" >> "$ETC/bot.env"
  fi
done <<< "$TEMPLATE"
unset nilai
if [[ ! -f $ETC/9router.env ]]; then
  # Diketik sendiri (boleh sama dengan password 9router laptop) supaya tidak tampil di layar atau log.
  # Kosong = dibuat acak. Kutip, backslash, $, dan spasi ditolak karena bisa merusak EnvironmentFile systemd.
  read -rsp "   Password dashboard 9router (kosong = acak): " PASS; echo
  if [[ -n $PASS ]]; then
    [[ $PASS =~ [\"\'\\\$[:space:]] ]] && { echo "Password tidak boleh berisi kutip, backslash, \$, atau spasi." >&2; exit 1; }
    read -rsp "   Ulangi password: " PASS2; echo
    [[ $PASS == "$PASS2" ]] || { echo "Password tidak sama, jalankan ulang skrip." >&2; exit 1; }
    unset PASS2
  else
    PASS=$(head -c 18 /dev/urandom | base64 | tr -d '/+=')
    echo "   Password acak dashboard 9router (tampil sekali ini, simpan di password manager): $PASS"
  fi
  install -o root -g "$BOT_USER" -m 640 /dev/null "$ETC/9router.env"
  printf 'INITIAL_PASSWORD=%s\n' "$PASS" > "$ETC/9router.env"
  unset PASS
fi

echo "== 9router $NINE_ROUTER_VERSION"
NR_PKG=$DATA/9router/node_modules/9router/package.json
if [[ ! -f $NR_PKG ]] || [[ $(node -p "require('$NR_PKG').version") != "$NINE_ROUTER_VERSION" ]]; then
  install -d -o "$BOT_USER" -g "$BOT_USER" -m 755 "$DATA/9router"
  (cd "$DATA" && sudo -u "$BOT_USER" -H npm install --prefix "$DATA/9router" --save-exact --ignore-scripts \
    --no-audit --no-fund "9router@$NINE_ROUTER_VERSION")
fi
node -p "'   terpasang: ' + require('$NR_PKG').version"

pasang_unit() {
  local nama=$1 isi=$2 path=$UNIT_DIR/$1
  if [[ -f $path ]] && ! cmp -s <(printf '%s\n' "$isi") "$path"; then
    cp -n "$path" "$path.bak-$STAMP"
  fi
  printf '%s\n' "$isi" > "$path"
  echo "   $nama"
}

HARDEN="NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
ReadWritePaths=$DATA"

echo "== unit systemd"
pasang_unit bot-pribadi-9router.service "[Unit]
Description=9router untuk bot-pribadi (127.0.0.1:20128)
After=network-online.target
Wants=network-online.target

[Service]
User=$BOT_USER
Group=$BOT_USER
Environment=HOME=$DATA
Environment=PORT=20128
Environment=HOSTNAME=127.0.0.1
Environment=NODE_ENV=production
EnvironmentFile=$ETC/9router.env
WorkingDirectory=$DATA/9router/node_modules/9router/app
ExecStart=/usr/bin/node --max-old-space-size=256 custom-server.js
Restart=on-failure
RestartSec=5
MemoryHigh=320M
MemoryMax=384M
$HARDEN

[Install]
WantedBy=multi-user.target"

pasang_unit bot-pribadi.service "[Unit]
Description=bot-pribadi (Telegram)
After=network-online.target bot-pribadi-9router.service
Wants=network-online.target bot-pribadi-9router.service
ConditionPathExists=$CODE/src/main.ts

[Service]
User=$BOT_USER
Group=$BOT_USER
EnvironmentFile=$ETC/bot.env
WorkingDirectory=$DATA
ExecStart=/usr/bin/node --disable-warning=ExperimentalWarning $CODE/src/main.ts
Restart=always
RestartSec=10
MemoryHigh=768M
MemoryMax=1G
$HARDEN

[Install]
WantedBy=multi-user.target"

pasang_unit bot-pribadi-restart.service "[Unit]
Description=Restart bot-pribadi sesudah deploy

[Service]
Type=oneshot
ExecStart=/usr/bin/systemctl try-restart bot-pribadi.service"

pasang_unit bot-pribadi-restart.path "[Unit]
Description=Pantau $CODE/.deploy

[Path]
PathChanged=$CODE/.deploy

[Install]
WantedBy=multi-user.target"

pasang_unit bot-pribadi-backup.service "[Unit]
Description=Backup SQLite bot-pribadi dan 9router

[Service]
Type=oneshot
User=$BOT_USER
Group=$BOT_USER
EnvironmentFile=$ETC/bot.env
ExecStart=/usr/bin/node --disable-warning=ExperimentalWarning $CODE/src/backup.ts
MemoryMax=128M
$HARDEN"

pasang_unit bot-pribadi-backup.timer "[Unit]
Description=Backup harian bot-pribadi

[Timer]
OnCalendar=*-*-* 03:30:00
RandomizedDelaySec=10min
Persistent=true

[Install]
WantedBy=timers.target"

systemctl daemon-reload

echo "== nyalakan"
systemctl enable --now bot-pribadi-9router.service bot-pribadi-restart.path bot-pribadi-backup.timer
systemctl enable bot-pribadi.service
if grep -q '^TELEGRAM_TOKEN=.\+' "$ETC/bot.env" && [[ -f $CODE/src/main.ts ]]; then
  systemctl restart bot-pribadi.service
else
  echo "   bot-pribadi belum dinyalakan: isi $ETC/bot.env dan deploy kode dulu, lalu: sudo systemctl start bot-pribadi"
fi

echo "== cek"
for i in $(seq 1 30); do ss -ltnH 'sport = :20128' | grep -q . && break; sleep 1; done
ss -ltnH 'sport = :20128'
if ss -ltnH 'sport = :20128' | grep -v '127.0.0.1:20128' | grep -q .; then
  echo "PERINGATAN: 9router listen di luar 127.0.0.1, hentikan: sudo systemctl stop bot-pribadi-9router" >&2
  exit 1
fi
systemctl is-active bot-pribadi-9router.service bot-pribadi-restart.path bot-pribadi-backup.timer
systemctl is-active bot-pribadi.service || true

echo "== RAM sesudah"; free -h
echo "Selesai."
