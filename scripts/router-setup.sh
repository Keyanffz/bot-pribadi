#!/usr/bin/env bash
# Jalankan di VPS: sudo bash router-setup.sh [subdomain]   (aman diulang; rollback: sudo bash router-setup.sh --rollback)
# Dashboard 9router lewat HTTPS di subdomain sendiri, dikunci login nginx (lapis pertama) + password 9router (lapis kedua).
# Butuh A record <subdomain> -> 38.9.47.250. Hanya menyentuh vhost "router" dan file miliknya.
set -euo pipefail
trap 'echo "GAGAL di baris $LINENO: $BASH_COMMAND" >&2' ERR

HOST=${1:-router.keynaffz.my.id}
VPS_IP=38.9.47.250
AV=/etc/nginx/sites-available/router
EN=/etc/nginx/sites-enabled/router
PW=/etc/nginx/router.htpasswd
ROUTER_PORT=20128
STAMP=$(date +%Y%m%d)

[[ $EUID -eq 0 ]] || { echo "Jalankan dengan sudo." >&2; exit 1; }

if [[ $HOST == --rollback ]]; then
  rm -f "$EN"
  nginx -t && systemctl reload nginx
  echo "Vhost router dilepas. Sisa (hapus manual kalau perlu): $AV, $PW, sertifikat subdomainnya."
  exit 0
fi

mapfile -t A < <(getent ahostsv4 "$HOST" | awk '{print $1}' | sort -u)
echo "A $HOST -> ${A[*]:-kosong}"
if [[ ${#A[@]} -ne 1 || ${A[0]} != "$VPS_IP" ]]; then
  echo "A record bukan tepat $VPS_IP. Tambah dulu di Jagoan Hosting, tunggu, lalu ulangi." >&2
  echo "(Cache negatif DNS VPS: sudo resolvectl flush-caches)" >&2
  exit 1
fi

if [[ ! -s $PW ]]; then
  read -rp "Username login nginx untuk dashboard 9router: " U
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
    echo "nginx -t GAGAL, vhost router dibatalkan." >&2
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

# /v1/ (API model) ditutup dari luar: bot memanggil 9router langsung di 127.0.0.1, jadi domain cukup untuk dashboard.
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

    auth_basic \"9router\";
    auth_basic_user_file $PW;

    add_header X-Robots-Tag \"noindex, nofollow\" always;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy no-referrer always;

    location /v1/ {
        return 404;
    }

    location / {
        proxy_pass http://127.0.0.1:$ROUTER_PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$http_connection;
        proxy_buffering off;
        proxy_read_timeout 1h;
    }
}"

curl -s -o /dev/null -w "tanpa login: %{http_code} (harus 401)\n" --resolve "$HOST:443:127.0.0.1" "https://$HOST/"
echo "Selesai. Buka https://$HOST/dashboard (login nginx, lalu password 9router)."
