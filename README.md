# bot-pribadi

Bot pribadi di Telegram (dan WhatsApp sebagai saluran kedua). Semua panggilan AI lewat 9router di `127.0.0.1:20128`. Model yang dipakai adalah combo `gpt` di 9router (model GPT lewat provider Codex), diatur lewat `AI_MODEL` dan `AI_MODEL_RADAR`. Pesan suara (voice note Telegram/WA) ditranskrip lewat `/v1/audio/transcriptions` 9router dengan model `cx/transcribe` (Codex Transcription, ikut login Codex; ganti lewat `AI_MODEL_SUARA`), memakai key `AI_KEY_CHAT`. Transkripnya diproses seperti pesan teks biasa dan ditampilkan di awal balasan. Gambar dibuat lewat `/v1/images/generations` dengan model `cx/gpt-image-2` (GPT Image lewat login Codex; ganti lewat `AI_MODEL_GAMBAR`), dipicu "bikinin gambar ..." atau `/gambar <deskripsi>`. Kalau yang dikirim foto dengan keterangan perintah ubah (mis. "ganti background jadi hijau"), foto itu diedit dan instruksinya dikirim bersama aturan tetap di `susunPromptEdit` (`src/ai.ts`): hanya yang diminta berubah, wajah/pose/cahaya/komposisi tetap, foto tetap foto, baju dan kulit yang kelihatan tidak ditambah-tambahi. Tiap modul boleh diarahkan ke penyedia lain lewat `AI_BASE_URL_<MODUL>`, `AI_KEY_<MODUL>`, dan `AI_MODEL_<MODUL>` (mis. radar ke model gratis OpenRouter, lihat `.env.example`). Semua panggilan chat mengirim `reasoning_effort` dari `AI_REASONING` (bawaan `low`) supaya token "berpikir" model penalaran tidak boros; kosongkan per modul lewat `AI_REASONING_<MODUL>=` kalau penyedianya menolak. Pengaturan bisa diubah dari chat lewat `/setel` (atau kalimat biasa, misalnya "radar pakai combo gemini"): combo/model per modul, batas token, reasoning, gaya jawaban, kueri dan selang Radar. Nilainya disimpan di tabel `kv` (`setel:*`), menimpa `.env`/`radar.json` tanpa restart, selalu lewat konfirmasi ya/tidak, dan `/setel batal` mengembalikan perubahan terakhir. API key, alamat server, dan kode tidak bisa diubah dari chat (daftar kunci yang boleh ada di `BOLEH` di `setel.ts`). Pesan yang di-reply ikut dikirim ke chat AI sebagai konteks, dan kalau isinya ada link, teks halamannya ikut diambil (maks 3.000 karakter) untuk cek keaslian.

Node 24, TypeScript dijalankan langsung oleh Node (type stripping, tanpa build), SQLite bawaan Node (`node:sqlite`). Satu-satunya dependency runtime adalah `baileys` (WhatsApp), dan hanya dimuat kalau `WA_AKTIF=1`.

## Struktur

| File | Isi |
|---|---|
| `src/main.ts` | titik masuk: Telegram, server lokal, penjadwal tiap menit, WA (opsional) |
| `src/core.ts` | logika inti, tidak tahu saluran apa yang dipakai (`handlePesan`) |
| `src/telegram.ts` | saluran Telegram (long polling, hanya chat ID pemilik, teks, foto, PDF, dan pesan suara) |
| `src/whatsapp.ts`, `src/wa-soket.ts` | saluran WhatsApp (Baileys), hanya nomor pemilik |
| `src/chat.ts` | modul chat AI, riwayat 12 putaran terakhir (pesan dan balasan bot, bercap waktu), bisa melihat jadwal 14 hari ke depan dan catatan logbook hari ini |
| `src/parse-uang.ts`, `src/keuangan.ts` | catatan keuangan, `/rekap`, `/batal` |
| `src/google.ts`, `src/jadwal.ts`, `src/slot.ts` | Google Calendar, slot kosong |
| `src/brief.ts` | brief pagi 06.00 WIB |
| `src/logbook.ts`, `src/jejak-kumpul.ts` | logbook MBKM, pengumpul jejak kerja (dipakai juga di laptop) |
| `src/radar.ts`, `src/radar-openrouter.ts`, `config/radar.json` | Radar promo dan model gratis |
| `src/loker.ts` | `/loker <kata kunci> [\| permintaan]` (`/magang <x>` = `/loker magang <x>`): cari lowongan/magang di Indonesia 14 hari terakhir lewat API publik freehire.me (gabungan Glints, LinkedIn, WhatJobs, tanpa key), lalu AI modul `loker` mengerjakan permintaannya atas 8 hasil teratas (bawaan: merangkum; mis. `\| jelaskan syaratnya`). AI hanya menyebut nomor, link ditempel bot. Kalau `AI_KEY_LOKER` kosong, batas token habis, atau AI error, daftar mentahnya tetap dikirim. Nama kota umum di kata kunci dipindah ke filter kota. Ide dari community-portals ai-job-search. Pantau otomatis: `/loker pantau <kata kunci>` (maks 10, disimpan di kv `loker_pantau`), `/loker lepas <nomor>`, `/loker cek`; dicek tiap 3 jam 06.00-24.00 WIB (jendela 3 hari), lowongan baru dirangkum dan dikirim sebagai pesan sendiri, terpisah dari Radar. Lowongan yang sudah dikirim atau dilihat lewat `/loker` dicatat di tabel `loker_dilihat` supaya tidak dikirim ulang |
| `src/absen.ts` | `/absen`: presensi online SiAdin (`mhs.dinus.ac.id`). Cek tiap 2 menit Senin-Sabtu 07.00-19.00 WIB, kabari saat dosen membuka absen, tombol absen di Telegram (hanya jalan kalau ditekan pemilik), pengingat "belum dibuka" 15 menit setelah mulai, `/absen riwayat`, absen otomatis 5 menit sebelum jam selesai kalau belum ditekan (`/absen otomatis mati|hidup`). Butuh `SIADIN_NIM` dan `SIADIN_PASSWORD` di `bot.env` |
| `src/markas-api.ts` | snapshot dan SSE untuk Markas, `POST /api/lapor` untuk bot TK |
| `src/server.ts` | server HTTP `127.0.0.1:20130` (tanpa port publik) |
| `src/penjadwal.ts` | tugas berkala (brief, Radar, logbook cadangan, mingguan) |
| `src/konfirmasi.ts`, `src/kirim.ts` | menunggu "ya/oke", kirim pesan ke pemilik |
| `src/ai.ts` | klien 9router, cek batas token dan lapor status |
| `src/status.ts`, `src/token.ts` | status bot (`/status`), pemakaian token (`/token`) |
| `src/backup.ts`, `src/db.ts`, `src/config.ts`, `src/waktu.ts` | backup, SQLite, env, waktu WIB |
| `scripts/` | setup VPS (sudo), deploy, login Google, pengirim jejak, pairing WA, vhost Markas |
| `markas/` | web Markas Bot 3D (Next.js statis) |

## Menyiapkan 9router

1. Pasang versi yang dipin: `npm i -g 9router@0.5.123`.
2. Jalankan `9router --host 127.0.0.1 --no-browser`, buka dashboard di `http://127.0.0.1:20128/dashboard`.
3. Providers: sambungkan **Codex** (login akun ChatGPT), lalu di Combos buat combo `gpt` berisi model GPT yang mau dipakai (misalnya `cx/gpt-6.1-terra`, `cx/gpt-6.2-sol`). Bot hanya memakai combo ini; MITM dan tunnel jangan diaktifkan.
4. API Keys: satu key per modul, isi ke `AI_KEY_<MODUL>`: `bot-chat`, `bot-keuangan`, `bot-jadwal`, `bot-logbook`, `bot-radar`, `bot-loker`. Modul `brief` tidak memanggil AI.

## Menjalankan

```bash
nvm use
npm install
cp .env.example .env
```

Isi `.env`: token bot dari @BotFather, chat ID Telegram pemilik, dan key 9router. Lalu:

```bash
npm start
```

Cek tipe: `npm run check`. Test: `npm test`.

Pesan dari chat selain milik pemilik, atau dari grup, diabaikan tanpa balasan.

Kamu bisa kasih konteks dan permintaan dalam satu pesan. Misalnya, "Tadi habis rapat kampus. Aku masih ada kelas sampai sore, jadi cariin magang frontend remote di Semarang yang dibayar." Chat AI membaca pesan utuh dan riwayat, lalu menjalankan fitur dengan detail yang relevan. Kalau ada detail wajib yang kurang, bot menanyakan detail itu saja. Pesan singkat seperti "bensin 20rb" tetap langsung dicatat. Jadwal baru dan perubahan pengaturan tetap perlu balasan ya/tidak. Jawaban AI boleh memicu fitur lewat satu baris `PERINTAH: ...` yang isinya masuk daftar perintah di `core.ts`.

Untuk revisi gambar, reply foto buatan bot dengan instruksi seperti "ganti background jadi hijau".

## Lowongan

- `/freelance frontend semarang` mencari lowongan bertipe kontrak di freehire. Bisa ditambah `| <permintaan>` seperti `/loker`.
- Kirim CV dalam PDF langsung, atau kirim hingga lima foto dengan caption seperti "tolong review CV ini" atau `/cv`. Maksimal 10 MB per kiriman. Bot membaca hingga lima halaman PDF dan mengirimnya ke model vision modul AI loker. CV PDF perlu `pdftoppm` dari paket `poppler-utils`. Freehire menerima kata kunci posisi dan skill hasil review untuk mencari lowongan.
- `/loker tren` menampilkan lima skill, kategori posisi, dan kota teratas dari lowongan Indonesia di freehire selama 14 hari terakhir. Grafik PNG memakai FFmpeg dengan decoder `librsvg`, dengan peringkat teks sebagai cadangan.

## Keuangan

- Pesan pendek berisi satu jumlah uang dicatat langsung oleh parser: `bensin 20rb`, `orderan 45rb`, `makan 15k`, `gaji 1,5jt`, `kopi Rp7.000`. Angka tanpa satuan di bawah 1000 tidak dianggap uang.
- Pesan dengan tanda tanya atau lebih dari 8 kata tidak dicatat parser.
- Kalimat yang memuat kata uang (`ribu`, `rb`, `jt`, `rp`, `goceng`, ...) tapi tidak terbaca parser dikirim ke AI (key `bot-keuangan`). Kalau AI menilai bukan catatan, pesan dijawab chat biasa. Catatan hasil AI disimpan dengan `sumber = 'ai'`.
- Jenis ditentukan dari kata kunci pemasukan (`orderan`, `tip`, `gaji`, `dapat`, ...). Selain itu dianggap pengeluaran. Daftar kategori ada di `src/parse-uang.ts`.
- `/rekap` atau `/rekap minggu`: sejak Senin minggu ini (WIB). `/rekap bulan`: sejak tanggal 1. Kalimat seperti "rekap dong" atau "brp pengeluaran minggu ini" sama dengan `/rekap`.
- Pendapatan bersih ngojol = pemasukan kategori `ojol` dikurangi pengeluaran `bensin` dan `motor`.
- `/batal` menghapus catatan keuangan paling akhir. Bisa diulang. "batal yg tadi" atau "hapus catatan terakhir" menghapus catatan uang atau logbook hari ini, mana yang paling baru.
- Pesan berisi dua nominal ("makan 15rb sama es teh 5rb") tidak dicatat; bot minta dikirim terpisah.
- Satu pesan hanya untuk satu transaksi. `bensin 20rb makan 15k` tidak dicatat.

## Status bot

Tabel `bot_status` menyimpan nama, keadaan (`kerja`, `nganggur`, `error`), label aktivitas, dan waktu laporan terakhir. `mati` tidak disimpan, tapi dihitung dari umur laporan, mengikuti aturan Kelas 3D:

- tanpa laporan lebih dari 2 menit: `nganggur`
- tanpa laporan lebih dari 30 menit: `mati`

Siapa yang melapor:
- Modul di `src/config.ts` (`chat`, `keuangan`, `jadwal`, `brief`, `logbook`, `radar`) melapor `kerja` saat bekerja (memanggil AI, Google, atau sumber Radar), `nganggur` sesudahnya, dan `error` kalau gagal. Proses bot mengirim denyut tiap 60 detik untuk semua modul itu, jadi modul tetap terhitung hidup selama service jalan. Keadaan `error` bertahan sampai pekerjaan berikutnya berhasil. Tugas berkala yang gagal diulang 10 menit kemudian.
- `telegram` melapor di tiap putaran long polling (paling lama 50 detik sekali). Kalau loop macet, keadaannya otomatis jadi `nganggur`, lalu `mati`.
- `whatsapp` (kalau aktif) melapor tiap 60 detik selama tersambung, dan `error` saat putus atau logout.
- Bot TK (luar proses) melapor lewat `POST /api/lapor`, lihat bagian Markas.

`/status` menampilkan semuanya beserta jam laporan terakhir (WIB).

## Token

Tiap jawaban AI dari 9router membawa field `usage`; `src/ai.ts` mencatatnya ke tabel `token_pakai` (waktu, modul, model, token) di database bot. Pemakaian per modul jadi tetap terpisah walau semua modul memakai API key 9router yang sama, dan tidak perlu membaca database 9router.

- Token = `total_tokens` (atau `prompt_tokens + completion_tokens`). Hari dihitung dalam WIB.
- `/token`: total hari ini dan 7 hari terakhir, per modul dan per model. Hari ini juga menampilkan persentase terhadap batas.

Batas harian per modul: bawaan di `src/config.ts`, bisa diganti dengan `BATAS_TOKEN_<MODUL>`. Sebelum memanggil AI, modul mengecek pemakaian hari ini. Kalau sudah mencapai batas, panggilan dibatalkan, keadaan modul jadi `error` dengan label `batas token`, dan kamu menerima pesan berisi angka pemakaian dan batasnya. Modul yang tidak punya batas di config selalu ditolak.

Pengecekan dilakukan sebelum panggilan, jadi satu panggilan terakhir bisa sedikit melewati batas. `NINE_ROUTER_DB` kini hanya dipakai untuk backup database 9router.

## Jadwal dan brief pagi

Google Calendar akun pribadi lewat REST (tanpa library). Satu login OAuth dipakai juga oleh Logbook (Sheets dan Drive), jadi scope-nya sekaligus: `calendar.events`, `spreadsheets`, `drive.file`.

Login Google (sekali, di laptop):

1. Google Cloud Console: buat project, aktifkan Google Calendar API, Google Sheets API, dan Google Drive API.
2. OAuth consent screen: tipe External, isi nama aplikasi dan email, tambahkan akunmu sebagai test user, lalu **Publish app** ke "In production". Kalau dibiarkan di mode Testing, refresh token kedaluwarsa tiap 7 hari. Aplikasi yang belum diverifikasi tetap bisa dipakai sendiri; saat login, klik Advanced lalu lanjutkan.
3. Credentials: Create OAuth client ID, tipe **Desktop app**. Isi `GOOGLE_CLIENT_ID` dan `GOOGLE_CLIENT_SECRET` di `.env` laptop.
4. Jalankan `npm run google:login`, buka URL yang dicetak di browser, login, izinkan. Refresh token tampil di terminal.
5. Salin ketiga nilai `GOOGLE_*` ke `/etc/bot-pribadi/bot.env` di VPS (`sudo -e`), lalu `sudo systemctl restart bot-pribadi`. Jangan tulis refresh token ke repo atau vault.

Pemakaian:
- Baca: "besok ada apa?", "jadwal minggu ini", "jadwal minggu depan", "lusa ada acara?", atau `/jadwal [hari ini|besok|lusa|minggu ini|minggu depan]`.
- Tulis: "tambah rapat Kamis jam 10", "jadwalkan ngopi sama Budi besok jam 4", "tambah deadline laporan Jumat". Kalimat biasa yang menyebut hari dan jenis acara juga dikenali, misalnya "besok aku ada janjian ketemu dosen" (kecuali pertanyaan; aturannya di `src/niat.ts`). AI (key `bot-jadwal`) mengurai jadi acara, bot menampilkan ringkasannya, dan baru menulis ke kalender setelah dibalas "ya" (berlaku 30 menit). Tanpa jam selesai, acara dibuat 1 jam.
- Deadline = acara seharian yang judulnya diawali "Deadline". Permintaan tentang deadline otomatis dibuat seharian.

Brief pagi dikirim sekali sehari mulai 06.00 WIB (kalau bot baru menyala setelah jam 6, brief hari itu langsung dikirim): jadwal hari ini, deadline 7 hari ke depan, slot kosong hari ini (07.00–22.00, minimal 30 menit), dan 3 temuan teratas Radar. `/brief` menampilkannya kapan saja.

## Logbook MBKM

Alur harian:

1. Siang: kirim catatan diawali `tadi`/`td`/`tdi`, `kegiatan:`, `logbook:` (wajib titik dua), `log:`, atau `catat logbook`; awalan `barusan`, `abis`, atau `hari ini` juga dikenali kalau ada kata kegiatan (ngajar, rapat, bantu, review, ...), misalnya "tadi ngajar Dev 3 materi routing". Foto yang dikirim ke bot (beberapa foto sekaligus sebagai album dibalas sekali) disimpan sebagai bukti hari itu (keterangan foto ikut jadi catatan) dan langsung diunggah ke Drive `Logbook MBKM/Minggu ke-N/` dengan nama seperti `Dokumentasi Jumat 27 Nov - Rapat sama dosen bahas progres.jpg`. Topik diambil dari keterangan foto, atau dari catatan teks terakhir hari itu kalau foto tanpa keterangan. Tanpa `LOGBOOK_MULAI`, foto masuk ke folder `Logbook MBKM` langsung. Kalau unggah gagal, foto diunggah ulang saat logbook ditulis. `/logbook` menampilkan catatan hari ini, `/logbook batal` menghapus yang terakhir. Catatan berisi jumlah uang ("tadi beli bensin 20rb") masuk keuangan, bukan logbook.
2. Besok pagi, sesi Claude Code pertama di laptop menjalankan `scripts/jejak-kerja.ts` lewat hook SessionStart (sekali sehari, di background, tanpa memakai kuota Claude). Skrip mengumpulkan jejak kemarin:
   - commit kemarin (author = `git config user.email`) dari semua repo sampai kedalaman 3 di `~/Documents/Udinus/Semester 5/`, dengan link GitHub;
   - entri tanggal kemarin di `Projects/<Nama>/Log/<Nama> - Log YYYY-MM.md` tiap proyek di vault;
   - judul atau permintaan pertama sesi Claude Code kemarin per folder (bukan isi percakapan).
   Proyek TK hanya ditandai "kerja di proyek TK", tanpa pesan commit, isi log, atau judul sesi.
3. Jejak dikirim lewat `ssh -W 127.0.0.1:20130` ke server lokal bot (tanpa port publik baru), dengan `JEJAK_TOKEN` di header. Token tidak muncul di daftar proses VPS.
4. Bot membaca baris judul sheet (`LOGBOOK_SHEET_ID`, opsional `LOGBOOK_SHEET_TAB`), lalu AI (key `bot-logbook`) menyusun draft per kolom. Kolom yang namanya mengandung "tanggal" diisi tanggal, kolom "bukti/dokumentasi/lampiran/link" diisi otomatis saat ditulis. Bagian yang tidak diketahui ditandai `[ISI: ...]`.
5. Koreksi lewat chat: "tambahin: konsultasi Pak Adit jam 2", "ubah: ...", "hapus: ...".
6. Tulis langsung (kalau `LOGBOOK_SHEET_ID` diisi dan sheet punya baris untuk tanggal itu, "Jumat, 27 November 2026" atau "2026-11-27"): tiap catatan, foto berketerangan, `/logbook batal`, atau jejak laptop/GitHub yang masuk membuat AI menyusun ulang kolom kegiatan dari semua bahan hari itu dan langsung menulisnya ke baris tersebut, tanpa draft dan "oke". Isi yang ditulis bot disimpan (kv `logbook_sheet_<tanggal>`); sel yang isinya berbeda dari tulisan bot dianggap diketik sendiri dan tidak ditimpa. Kolom Minggu tidak disentuh. Kolom Dokumentasi (di-merge per minggu) diisi link folder Drive "Minggu ke-N" saat masih kosong dan sudah ada foto. `/logbook buat` dan `/logbook kemarin` menulis ulang. Kalau tanggalnya tidak ada di sheet (misalnya hari Sabtu), alur draft di bawah yang dipakai: balas "oke" untuk menambah baris baru, dengan link foto dan commit di kolom bukti.
7. Cadangan: kalau sampai 06.00 belum ada jejak kemarin dari laptop, bot membuat draft dari commit GitHub (`GITHUB_USER`, `GITHUB_TOKEN`; search API, commit repo TK disamarkan) dan catatan chat. Kalau jejak laptop datang belakangan, draft diganti (selama belum ditulis).

Tiap Senin 10.00 bot mengirim draft "Kegiatan Minggu ke-N" (Deskripsi Singkat, Capaian Kegiatan, Perangkat Keras, Perangkat Lunak, Materi, Tugas) dari logbook Senin sampai Minggu sebelumnya, hanya ke chat. N dihitung dari `LOGBOOK_MULAI` (tanggal mulai program, `YYYY-MM-DD`).

Penyiapan:
- `GITHUB_TOKEN`: fine-grained token read-only (Contents: read, Metadata: read) untuk repo yang perlu.
- Laptop: buat `~/.config/bot-pribadi/jejak.env` (mode 600) berisi `JEJAK_TOKEN=<nilai dari setup VPS>`. Opsional: `VPS_HOST`, `BOT_PORT`, `AKAR_REPO`, `VAULT`.
- Hook: tambahkan isi `scripts/hook-sessionstart.json` ke `hooks` di `~/.claude/settings.json`. Hook memakai Node 24 dari nvm (`~/.nvm/versions/node/v24.11.1`); sesuaikan path kalau versi nvm berganti.
- Uji tanpa mengirim: `node scripts/jejak-kerja.ts --cetak`. Kirim ulang hari ini: `--paksa`.

Foto bukti di Drive hanya bisa dibuka akunmu sendiri. Kalau dosen perlu membukanya, bagikan folder "Logbook MBKM" dari Drive.

## Radar

Mencari promo/diskon langganan AI dan model AI gratis, untuk kamu sendiri. Jalan terus di latar, satu putaran tiap `selangMenit` (bawaan 30 menit; ubah di config lalu restart bot). Sumber diatur di `config/radar.json` (atau `RADAR_CONFIG`):

- OpenRouter `/api/v1/models`: snapshot disimpan, lalu dibandingkan dengan putaran sebelumnya. Model yang baru gratis (harga prompt dan completion 0) dan model yang turun harga dicatat tanpa AI. Putaran pertama hanya menyimpan snapshot.
- Hacker News lewat Algolia API, dengan kueri dan minimal poin di config.
- Reddit lewat API resmi OAuth (app-only). Reddit menolak JSON dan RSS tanpa login dari laptop maupun VPS (403/429), jadi Reddit hanya jalan kalau `REDDIT_CLIENT_ID` dan `REDDIT_CLIENT_SECRET` diisi (buat app tipe "script" di reddit.com/prefs/apps). Tanpa itu dilewati.
- Berita lewat RSS pencarian Google News (kueri `berita.id` dengan lokal Indonesia, `berita.en` dengan lokal US, dibatasi 1 hari terakhir) dan Bing News (`berita.en`). Nama penerbit ikut jadi sumber, misalnya `Kompas (Google News)`. X dan Threads diambil lewat scraping, lihat poin berikut.
- X dan Threads lewat Chromium versi headless (`playwright-core`, browser `/usr/bin/chromium-headless-shell` atau `CHROME_PATH`; gambar, video, dan font tidak dimuat) memakai sesi login akunmu sendiri. Kueri di `sosmed.x` dan `sosmed.threads`, jalan paling cepat tiap `sosmed.selangMenit` (bawaan 60) dengan jeda 3 detik antar-kueri. Ini scraping dan melanggar ToS X/Meta: akunmu bisa dibatasi atau di-suspend, jadi sebaiknya pakai akun cadangan. Tanpa file sesi, atau kalau cookie login (`auth_token` X, `sessionid` Threads) tidak ada, platform itu dilewati. Kalau sesi kedaluwarsa (halaman dialihkan ke login), bot mengabari sekali sehari lewat Telegram. Selector DOM X/Threads bisa berubah; kalau hasilnya tiba-tiba 0, cek `AMBIL_X`/`AMBIL_THREADS` di `src/radar-sosmed.ts`.
- RSS/Atom blog dan changelog provider (Google AI, Google Developers, OpenAI, Hugging Face, GitHub Changelog). Anthropic tidak menyediakan RSS di `/news/rss.xml`.

Semua sumber jalan bersamaan; jeda 1,5 detik hanya antar-panggilan ke host yang sama. Sumber atau kueri yang gagal dilewati tanpa menggagalkan yang lain. Item diambil dari 24 jam terakhir (bukan sejak putaran terakhir, karena berita sering masuk indeks telat). Jeda per host, User-Agent generik `radar-bot/1.0`, tanpa browser headless dan tanpa scraping. Duplikat dibuang berdasarkan URL (tabel `radar_item`). Judul kembar dalam satu putaran (berita yang sama dari Google dan Bing) dibuang. Item baru (maksimal `maksItemPerPutaran`, bawaan 75) yang judul/cuplikannya tidak menyebut harga, gratis, promo, diskon, dan sejenisnya (`KATA_LAYAK` di `radar.ts`) langsung diberi skor 0 tanpa AI; sisanya dinilai AI dalam batch 25 yang jalan bersamaan, beserta cuplikannya (key `bot-radar`, model `AI_MODEL_RADAR`, bawaan `gpt`): skor relevansi 0–10, kategori (promo, model_gratis, rilis, lainnya), dan tanda curiga (phishing, jual/sharing akun, melanggar ToS).

- Skor 7 ke atas dan tidak curiga: langsung dikirim begitu ditemukan, lengkap dengan sumber dan link.
- Ringkasan 19.00 WIB: item skor 5 ke atas dari 24 jam terakhir yang belum dikirim. Item curiga ditaruh terpisah dengan peringatan.
- Brief pagi: 3 teratas dari 24 jam terakhir.
- `/radar` menampilkan 10 teratas, `/radar cek` menjalankan satu putaran sekarang.

Kalau 9router menolak model di `AI_MODEL_RADAR`, isi dengan nama combo atau model lain yang ada di dashboard.

### Login X/Threads untuk Radar

1. Di laptop: `node scripts/sosmed-login.ts`. Chrome biasa (tanpa kendali otomatis, dengan profil terpisah `data/sosmed-profil`) terbuka dengan tab login X dan Threads. Login sendiri di sana (lewat Google juga bisa), lalu tutup jendela Chrome-nya. Sesi disimpan ke `data/sosmed-sesi.json`. Profil dan file sesi setara password, jangan di-commit. Chrome yang dikendalikan Playwright ditolak login Google dan dibatasi X, karena itu login tidak lewat Playwright.
2. Salin ke VPS dan restart bot:

   ```bash
   scp data/sosmed-sesi.json keyens@38.9.47.250:/tmp/sosmed-sesi.json
   ssh -t keyens@38.9.47.250 'sudo install -o keybot -g keybot -m 600 /tmp/sosmed-sesi.json /var/lib/keybot/sosmed-sesi.json && rm /tmp/sosmed-sesi.json && sudo systemctl restart bot-pribadi'
   ```

Lokasi sesi di bot: `SOSMED_SESI`, bawaan `sosmed-sesi.json` di folder yang sama dengan `DB_PATH`. Bot memperbarui file itu sesudah tiap putaran supaya cookie tidak cepat kedaluwarsa. VPS butuh paket `chromium-headless-shell` dan batas RAM unit bot 1 GB; keduanya dipasang `vps-setup.sh`.

## Markas Bot 3D

Web statis di `markas/` (Next.js `output: export`, React Three Fiber, TypeScript), memakai aset dan komponen Kelas 3D yang disalin (`gedung.glb`, `avatar-laki.glb`, `avatar-perempuan.glb`, `lib/scene/graf.ts`, `gerak.ts`, `components/dunia.ts`, dan potongan `avatar.tsx`, `keadaan.ts`, `tampilan.ts`). File `.blend` tidak disalin karena web hanya butuh `.glb`.

| Ruangan Markas | Ruangan di `gedung.glb` | Isi |
|---|---|---|
| Ruang Pribadi | kelas Developer | chat, jadwal, keuangan, logbook, brief, telegram, whatsapp |
| Ruang Radar | kelas Data Science | radar |
| Ruang TK | ruang koordinator | bot TK (`tk`, `tk-*`): status dan jumlah antrean saja |

Keadaan ke avatar (`lib/markas.ts`, diuji `markas/lib/markas.test.ts`):
- kerja: duduk di mejanya sambil mengetik, label aktivitas di atas kepala, layar laptop biru;
- nganggur: ke beanbag (Ruang TK: kursi tamu), kalau penuh berdiri di titik istirahat;
- error atau lewat batas token: angkat tangan di mejanya, layar merah;
- mati: berjalan keluar lewat pintu gedung.

Di atas avatar: nama, aktivitas, token hari ini, dan ⚠ kalau pemakaian hari ini sudah 80% dari batas. Papan token di dinding Ruang Pribadi (seberang pintu): total hari ini, per bot, per model, sisa jatah gratis Gemini (`JATAH_GEMINI_HARIAN`, bawaan 1.000.000 token; hanya menghitung model `gemini/...`, jadi kosong selama bot memakai GPT), dan grafik 7 hari.

Data: bot menyediakan `GET /api/snapshot` dan `GET /api/events` (SSE, dikirim saat berubah, dicek tiap 5 detik) di `127.0.0.1:20130`. Bot TK nanti melapor dengan `POST /api/lapor` (header `Authorization: Bearer <LAPOR_TOKEN>`, body `{"nama":"tk","keadaan":"kerja","aktivitas":"absen pagi","antrean":3}`). Nama hanya boleh `tk` atau `tk-<huruf/angka>`, aktivitas dipotong 40 karakter. Jangan kirim nama guru atau wali murid.

Lokal: `cd markas && npm install && npm test`. Tampilan dicek sendiri dengan `npm run dev` (port 3000, `/api` diteruskan ke bot lokal di 20130); matikan lagi sesudahnya.

Deploy (build di laptop, tidak di VPS):

1. DNS di Jagoan Hosting: A record `markas.keynaffz.my.id` ke `38.9.47.250`.
2. Vhost, basic auth, dan sertifikat (Key, sudo): salin `scripts/markas-setup.sh` ke VPS lalu `sudo bash markas-setup.sh`. Skrip berhenti kalau A record belum tepat, meminta username dan password login (disimpan sebagai hash SHA-512 di `/etc/nginx/markas.htpasswd`), memasang vhost HTTP sementara, `certbot certonly --nginx`, lalu vhost penuh. `nginx -t` gagal = dibatalkan. Rollback: `sudo bash markas-setup.sh --rollback`.
3. `scripts/deploy-markas.sh` dari laptop: test, build, rsync `markas/out/` ke `/var/www/markas/`.

Lewat nginx hanya `/api/snapshot` dan `/api/events` yang diteruskan; `/jejak`, `/api/lapor`, dan rute lain tidak bisa dibuka dari luar. Di VPS sendiri, user lain bisa membaca snapshot lewat `127.0.0.1:20130` (isinya status dan angka token saja).

## WhatsApp (Baileys)

Saluran kedua dengan nomor cadangan (bukan nomor utama). Logika sama dengan Telegram (`handlePesan`), hanya adapter `src/whatsapp.ts`.

- Hanya pesan pribadi dari `WA_NOMOR_PEMILIK` (format 62...) yang dilayani. WhatsApp baru kadang mengirim alamat LID; LID pemilik dikenali dari pesan yang membawa nomornya, lalu disimpan. Grup, status, dan newsletter diabaikan.
- Tidak ada kirim massal: bot hanya membalas pesanmu, dengan jeda 1,5–3 detik per pesan.
- Notifikasi (brief, Radar, draft logbook) tetap lewat Telegram.
- Kalau sesi WA putus, keadaan `whatsapp` jadi `error`, bot memberi tahu lewat Telegram sekali, lalu mencoba menyambung ulang (jeda 5 detik sampai 5 menit). Kalau logout (perangkat dilepas atau nomor diblokir), bot berhenti mencoba dan memberi tahu cara memasangkan ulang.
- Data sesi di `/var/lib/keybot/wa-auth/` (mode 700, tidak masuk repo).

Menyambungkan (di VPS, Key, karena butuh `sudo -u keybot`):

1. Isi `WA_AKTIF=1`, `WA_NOMOR_PEMILIK`, dan `WA_NOMOR_BOT` di `bot.env`.
2. Pasangkan dengan pairing code (VPS tanpa desktop, jadi tanpa QR):

   ```bash
   ssh -t keyens@38.9.47.250 'sudo systemctl stop bot-pribadi && sudo -u keybot env DATA_DIR=/var/lib/keybot node /opt/bot-pribadi/scripts/wa-pair.ts <nomor-cadangan>; sudo systemctl start bot-pribadi'
   ```

   Masukkan kode yang tampil di HP nomor cadangan: WhatsApp > Perangkat tertaut > Tautkan perangkat > Tautkan dengan nomor telepon.

Menyambung ulang setelah logout: hentikan bot, hapus folder `/var/lib/keybot/wa-auth` (ketik manual), lalu ulangi langkah 2.

Risiko: Baileys bukan API resmi WhatsApp. Nomor yang dipakai bot bisa dibatasi atau diblokir permanen, terutama kalau mengirim banyak pesan, mengirim ke orang yang tidak menyimpan nomornya, atau nomornya baru. Karena itu dipakai nomor cadangan, hanya untuk ngobrol dengan dirimu sendiri. Jangan pakai nomor utama, dan jangan pakai bot ini untuk mengirim ke orang lain.

## Deploy ke VPS

VPS `keyens@38.9.47.250` dipakai bareng. Bot tidak memakai vhost, port publik, atau port baru di firewall. Langkah yang butuh sudo dijalankan Key.

| Path di VPS | Isi | Pemilik |
|---|---|---|
| `/opt/bot-pribadi/` | kode (`src/`, `config/`, `scripts/`, `package*.json`, `node_modules/`), dikirim `scripts/deploy.sh` | `keyens` |
| `/etc/bot-pribadi/bot.env` | env bot (semua kunci di `.env.example`) | `root:keybot` 640 |
| `/etc/bot-pribadi/9router.env` | `INITIAL_PASSWORD` dashboard 9router | `root:keybot` 640 |
| `/var/lib/keybot/` | home user `keybot` (700): `bot.sqlite`, `.9router/`, `9router/` (paket npm), `backup/`, `logbook/` (foto), `wa-auth/` (sesi WA) | `keybot` |
| `/var/www/markas/` | hasil build Markas, dikirim `scripts/deploy-markas.sh` | `keyens` |

| Unit | Isi |
|---|---|
| `bot-pribadi-9router.service` | 9router 0.5.123, `127.0.0.1:20128`, `MemoryHigh=320M`, `MemoryMax=384M` |
| `bot-pribadi.service` | bot, `MemoryHigh=256M`, `MemoryMax=384M` (256 MB jadi batas lunak; Baileys menambah ±50 MB saat WA aktif) |
| `bot-pribadi-restart.path` + `.service` | restart bot saat `/opt/bot-pribadi/.deploy` berubah |
| `bot-pribadi-backup.timer` + `.service` | backup harian 03.30 WIB |

Semua unit berjalan sebagai `keybot` (tanpa sudo) dengan `ProtectSystem=strict` dan hanya boleh menulis ke `/var/lib/keybot`.

9router tidak dijalankan lewat CLI `9router`, karena CLI-nya bawaan listen di `0.0.0.0`, masuk mode tray tanpa TTY, memaksa heap 6 GB, dan mengecek update. Unit langsung menjalankan `app/custom-server.js` dengan `HOSTNAME=127.0.0.1`. Paket dipasang dengan `--ignore-scripts` karena server memakai `node:sqlite` bawaan Node 24.

### Pertama kali

1. Salin skrip lalu jalankan setup (Key, butuh password sudo):

   ```bash
   ssh keyens@38.9.47.250 "mkdir -p ~/bot-pribadi-setup" && scp scripts/vps-setup.sh scripts/vps-rollback.sh keyens@38.9.47.250:~/bot-pribadi-setup/
   ```

   ```bash
   ssh -t keyens@38.9.47.250 'sudo bash ~/bot-pribadi-setup/vps-setup.sh'
   ```

   Skrip menampilkan `free -h` sebelum dan sesudah, membuat user `keybot`, memasang 9router, unit, dan timer. Skrip meminta password dashboard 9router (ketik sendiri, misalnya sama dengan 9router laptop; kosong = dibuat acak). `JEJAK_TOKEN`, `LAPOR_TOKEN`, dan password acak hanya tampil sekali saat dibuat: simpan di password manager. Dijalankan ulang, skrip hanya menambah kunci env yang belum ada, isi lama tidak diubah.

2. Buka dashboard 9router lewat SSH tunnel (port laptop 20129, supaya tidak bentrok dengan 9router lokal):

   ```bash
   ssh -N -L 20129:127.0.0.1:20128 -L 1455:127.0.0.1:1455 keyens@38.9.47.250
   ```

   Buka `http://127.0.0.1:20129/dashboard`, login dengan password tadi. Providers: Codex → Connect, login akun ChatGPT di browser laptop. Callback login Codex selalu ke `localhost:1455` (karena itu port 1455 ikut di-tunnel); kalau halaman callback gagal terbuka, salin URL lengkapnya dari address bar ke kolom "paste callback URL manually" di dashboard. Lalu buat combo `gpt` seperti 9router laptop. API Keys: buat `bot-chat`, `bot-keuangan`, `bot-jadwal`, `bot-logbook`, `bot-radar`. Jangan aktifkan tunnel atau MITM.

   Opsional, dashboard lewat domain (tanpa tunnel, bisa dari HP): tambah A record `router.keynaffz.my.id -> 38.9.47.250` di Jagoan Hosting, lalu

   ```bash
   scp scripts/router-setup.sh keyens@38.9.47.250:~/bot-pribadi-setup/ && ssh -t keyens@38.9.47.250 'sudo bash ~/bot-pribadi-setup/router-setup.sh'
   ```

   Skrip memasang vhost nginx `router` dengan HTTPS (certbot) dan login nginx (username dan password diketik saat skrip jalan), di depan password 9router. `/v1/` ditutup dari luar karena bot memanggil 9router langsung di `127.0.0.1`. Login Codex lewat domain: callback ke `localhost:1455` pasti gagal dibuka, jadi salin URL-nya ke kolom "paste callback URL manually". Subdomain lain: `router-setup.sh nama.keynaffz.my.id`. Lepas: `router-setup.sh --rollback`.

3. Isi env bot:

   ```bash
   ssh -t keyens@38.9.47.250 'sudo -e /etc/bot-pribadi/bot.env'
   ```

4. Kirim kode dari laptop, lalu nyalakan bot sekali:

   ```bash
   scripts/deploy.sh
   ```

   ```bash
   ssh -t keyens@38.9.47.250 'sudo systemctl start bot-pribadi'
   ```

### Update

```bash
scripts/deploy.sh
```

Skrip mengirim `src/`, `config/`, `scripts/`, dan `package*.json` lewat rsync, menjalankan `npm ci --omit=dev` di VPS (hanya `baileys`), lalu menulis `.deploy` sehingga systemd me-restart bot. Tanpa sudo. Ganti isi env: `sudo -e /etc/bot-pribadi/bot.env` lalu `sudo systemctl restart bot-pribadi`.

Update 9router: ubah `NINE_ROUTER_VERSION` di `scripts/vps-setup.sh`, baca catatan rilisnya, salin dan jalankan ulang skrip, lalu `sudo systemctl restart bot-pribadi-9router`.

### Log dan cek

```bash
ssh keyens@38.9.47.250 'systemctl status bot-pribadi bot-pribadi-9router --no-pager'
```

```bash
ssh keyens@38.9.47.250 'journalctl -u bot-pribadi -n 50 --no-pager'
```

Untuk mengikuti log langsung: `journalctl -u bot-pribadi -f` (atau `-u bot-pribadi-9router`). `journalctl` tanpa sudo butuh `keyens` di grup `systemd-journal`. Jadwal backup: `systemctl list-timers bot-pribadi-backup.timer`.

### Backup dan restore

Tiap hari 03.30 WIB (acak sampai 10 menit, dikejar kalau VPS mati saat itu): `bot-YYYY-MM-DD.sqlite` dan `9router-YYYY-MM-DD.sqlite` di `/var/lib/keybot/backup/`, disimpan 7 hari. Backup 9router memuat token login provider dan key modul, jadi foldernya 700. Backup ada di disk VPS yang sama; salin ke laptop sesekali kalau perlu. Foto logbook (`logbook/`) dan sesi WA (`wa-auth/`) tidak ikut backup: foto diunggah ke Drive saat logbook ditulis, sesi WA cukup dipasangkan ulang.

Backup manual: `sudo systemctl start bot-pribadi-backup`. Restore bot: `sudo systemctl stop bot-pribadi`, salin file backup ke `/var/lib/keybot/bot.sqlite` (pemilik `keybot`, mode 600), hapus `bot.sqlite-wal` dan `bot.sqlite-shm` kalau ada, lalu `sudo systemctl start bot-pribadi`.

### Rollback

```bash
ssh -t keyens@38.9.47.250 'sudo bash ~/bot-pribadi-setup/vps-rollback.sh'
```

Unit dimatikan dan dilepas. Data, env, kode, dan user `keybot` dibiarkan. Menghapus total (tidak bisa dibatalkan, ketik manual): `userdel keybot`, lalu hapus `/var/lib/keybot`, `/etc/bot-pribadi`, dan `/opt/bot-pribadi`.
