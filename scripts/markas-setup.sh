#!/usr/bin/env bash
# Jalankan di VPS: sudo bash markas-setup.sh   (aman diulang; rollback: sudo bash markas-setup.sh --rollback)
# Butuh A record markas.keynaffz.my.id -> 38.9.47.250. Hanya menyentuh vhost "markas" dan file miliknya.
set -euo pipefail
trap 'echo "GAGAL di baris $LINENO: $BASH_COMMAND" >&2' ERR

HOST=markas.keynaffz.my.id
VPS_IP=38.9.47.250
WEB=/var/www/markas
AV=/etc/nginx/sites-available/markas
EN=/etc/nginx/sites-enabled/markas
PW=/etc/nginx/markas.htpasswd
BOT_PORT=20130
STAMP=$(date +%Y%m%d)
DEPLOYER=${SUDO_USER:-}

[[ $EUID -eq 0 ]] || { echo "Jalankan dengan sudo." >&2; exit 1; }

if [[ ${1:-} == --rollback ]]; then
  rm -f "$EN"
  nginx -t && systemctl reload nginx
  echo "Vhost markas dilepas. Sisa (hapus manual kalau perlu): $AV, $PW, $WEB, sertifikat $HOST."
  exit 0
fi

[[ -n $DEPLOYER && $DEPLOYER != root ]] || { echo "Jalankan lewat sudo dari user biasa (mis. keyens)." >&2; exit 1; }

mapfile -t A < <(getent ahostsv4 "$HOST" | awk '{print $1}' | sort -u)
echo "A $HOST -> ${A[*]:-kosong}"
if [[ ${#A[@]} -ne 1 || ${A[0]} != "$VPS_IP" ]]; then
  echo "A record bukan tepat $VPS_IP. Tambah dulu di Jagoan Hosting, tunggu, lalu ulangi." >&2
  echo "(Cache negatif DNS VPS: sudo resolvectl flush-caches)" >&2
  exit 1
fi

install -d -o "$DEPLOYER" -g "$DEPLOYER" -m 755 "$WEB"
[[ -f $WEB/index.html ]] || echo '<!doctype html><title>Markas</title><p>Belum dideploy.</p>' > "$WEB/index.html"

if [[ ! -s $PW ]]; then
  read -rp "Username login Markas: " U
  read -rsp "Password: " P1; echo
  read -rsp "Ulangi password: " P2; echo
  [[ -n $U && -n $P1 && $P1 == "$P2" ]] || { echo "Username kosong atau password tidak sama." >&2; exit 1; }
  install -o root -g www-data -m 640 /dev/null "$PW"
  printf '%s:%s\n' "$U" "$(printf '%s' "$P1" | openssl passwd -6 -stdin)" > "$PW"
  unset P1 P2
  echo "Login dibuat di $PW."
fi

pasang() {
  local isi=$1
  if [[ -f $AV ]] && ! cmp -s <(printf '%s\n' "$isi") "$AV"; then cp -n "$AV" "$AV.bak-$STAMP"; fi
  printf '%s\n' "$isi" > "$AV"
  ln -sfn "$AV" "$EN"
  if nginx -t; then
    systemctl reload nginx
  else
    rm -f "$EN"
    [[ -f $AV.bak-$STAMP ]] && cp "$AV.bak-$STAMP" "$AV" && ln -sfn "$AV" "$EN" && nginx -t && systemctl reload nginx
    echo "nginx -t GAGAL, vhost markas dibatalkan." >&2
    exit 1
  fi
}

if [[ ! -d /etc/letsencrypt/live/$HOST ]]; then
  echo "== vhost HTTP sementara + sertifikat"
  pasang "server {
    listen 80;
    listen [::]:80;
    server_name $HOST;
    root /var/www/html;
    location / { return 404; }
}"
  certbot certonly --nginx -d "$HOST" --non-interactive
fi

echo "== vhost penuh"
pasang "server {
    listen 80;
    listen [::]:80;
    server_name $HOST;
    return 301 https://\$host\$request_uri;
}

server {
    listen 443 ssl;
    listen [::]:443 ssl;
    http2 on;
    server_name $HOST;

    ssl_certificate     /etc/letsencrypt/live/$HOST/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/$HOST/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;

    auth_basic \"Markas\";
    auth_basic_user_file $PW;

    add_header X-Robots-Tag \"noindex, nofollow\" always;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy no-referrer always;

    root $WEB;
    index index.html;

    location / {
        try_files \$uri \$uri.html \$uri/ =404;
    }

    location = /api/snapshot {
        proxy_pass http://127.0.0.1:$BOT_PORT;
    }

    location = /api/events {
        proxy_pass http://127.0.0.1:$BOT_PORT;
        proxy_http_version 1.1;
        proxy_set_header Connection \"\";
        proxy_buffering off;
        proxy_read_timeout 1h;
    }

    location /api/ {
        return 404;
    }
}"

curl -s -o /dev/null -w "tanpa login: %{http_code} (harus 401)\n" --resolve "$HOST:443:127.0.0.1" "https://$HOST/"
echo "Selesai. Deploy web dari laptop: scripts/deploy-markas.sh"
