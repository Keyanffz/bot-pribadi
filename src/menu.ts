import { FITUR_SERVER, NAMA_PEMILIK } from "./config.ts";
import type { Tombol } from "./kirim.ts";
import { jamWIB, labelTanggal, menitWIB, tanggalWIB } from "./waktu.ts";

// Menu di dalam chat (tombol inline di bawah pesan bot). Data tombol: "m" = menu utama, "m:<kategori>",
// "m:<kategori>:<aksi>". Pindah kategori mengedit pesan yang sama; aksi dijalankan dan hasilnya jadi pesan baru.
// Hapus data (/batal) sengaja tidak diberi tombol, supaya tidak terhapus karena salah pencet.

// Aksi yang butuh isian bertanya dulu; pesan berikutnya diberi awalan lalu diproses seperti biasa.
type Aksi = { label: string; perintah: string } | { label: string; tanya: string; awalan?: string };

const MENU: { label: string; aksi: Aksi[] }[] = [
  {
    label: "💰 Uang",
    aksi: [
      { label: "➕ Catat transaksi", tanya: 'Ketik transaksinya, mis. "bensin 20rb" atau "gaji 1,5jt, makan 15k".' },
      { label: "📊 Rekap minggu ini", perintah: "/rekap" },
      { label: "📊 Rekap bulan ini", perintah: "/rekap bulan" },
    ],
  },
  {
    label: "📅 Jadwal",
    aksi: [
      { label: "Hari ini", perintah: "/jadwal hari ini" },
      { label: "Besok", perintah: "/jadwal besok" },
      { label: "Minggu ini", perintah: "/jadwal minggu ini" },
      { label: "Minggu depan", perintah: "/jadwal minggu depan" },
      { label: "☀️ Brief hari ini", perintah: "/brief" },
      { label: "➕ Tambah jadwal", tanya: 'Acara apa dan kapan? Mis. "rapat himpunan Kamis jam 10".', awalan: "tambah jadwal" },
    ],
  },
  {
    label: "📝 Logbook",
    aksi: [
      { label: "➕ Catat kegiatan", tanya: 'Kegiatannya apa? Mis. "ngajar Dev 3 materi routing".', awalan: "logbook:" },
      { label: "Hari ini", perintah: "/logbook" },
      { label: "Kemarin", perintah: "/logbook kemarin" },
      { label: "Lihat draft", perintah: "/logbook draft" },
      { label: "Susun draft", perintah: "/logbook buat" },
    ],
  },
  {
    label: "🔍 Cari & Radar",
    aksi: [
      { label: "🔍 Cari info", tanya: 'Mau cari apa? Mis. "promo gemini mahasiswa" atau "harga iphone 17 | mana yang paling murah".', awalan: "/cari" },
      { label: "📡 Temuan radar", perintah: "/radar" },
      { label: "🔄 Cek radar sekarang", perintah: "/radar cek" },
    ],
  },
  {
    label: "💼 Loker",
    aksi: [
      { label: "🔍 Cari lowongan", tanya: 'Lowongan apa? Mis. "magang frontend semarang".', awalan: "/loker" },
      { label: "🔍 Cari freelance", tanya: 'Freelance apa? Mis. "desain UI remote".', awalan: "/freelance" },
      { label: "📈 Tren loker", perintah: "/loker tren" },
      { label: "👀 Pantau lowongan", tanya: 'Lowongan apa yang mau dipantau? Mis. "magang web semarang".', awalan: "/loker pantau" },
      { label: "📋 Daftar pantau", perintah: "/loker pantau" },
      { label: "🔄 Cek pantauan", perintah: "/loker cek" },
    ],
  },
  {
    label: "🎓 Absen",
    aksi: [
      { label: "Presensi hari ini", perintah: "/absen" },
      { label: "Riwayat absen", perintah: "/absen riwayat" },
    ],
  },
  {
    label: "🎨 Gambar",
    aksi: [{ label: "🎨 Bikin gambar", tanya: 'Gambar apa? Mis. "kucing pakai topi di atas motor".', awalan: "/gambar" }],
  },
  {
    label: "⚙️ Bot",
    aksi: [
      { label: "Status bot", perintah: "/status" },
      { label: "Token", perintah: "/token" },
      ...(FITUR_SERVER
        ? [
            { label: "Server", perintah: "/server" },
            { label: "Restart TK", perintah: "/restart tk" },
            { label: "Update TK (BE+FE)", perintah: "/update tk" },
            { label: "Update TK BE", perintah: "/update tk be" },
            { label: "Update TK FE", perintah: "/update tk fe" },
          ]
        : []),
      { label: "❓ Bantuan", perintah: "/bantuan" },
    ],
  },
];

export type Layar = { teks: string; tombol: Tombol[][] };

const perDua = (t: Tombol[]) => Array.from({ length: Math.ceil(t.length / 2) }, (_, i) => t.slice(i * 2, i * 2 + 2));

const TIPS = [
  'Bisa langsung ketik juga, mis. "bensin 20rb" atau "besok ada apa?".',
  'Reply pesan bot lalu tanya "ini asli?" buat ngecek promo atau berita.',
  "Kirim foto dengan keterangan, nanti jadi bukti logbook.",
  "Males ngetik? Kirim pesan suara aja, maksimal 2 menit.",
  "Kirim PDF CV kalau mau direview.",
  'Bilang "cariin promo ..." dan aku cariin di berita 7 hari terakhir.',
];

export function sapaan(now = Date.now()): string {
  const jam = Math.floor(menitWIB(now) / 60);
  const [ikon, salam] =
    jam < 4 ? ["🌙", `Masih melek, ${NAMA_PEMILIK}?`]
    : jam < 11 ? ["🌤", `Selamat pagi, ${NAMA_PEMILIK}!`]
    : jam < 15 ? ["☀️", `Selamat siang, ${NAMA_PEMILIK}!`]
    : jam < 18 ? ["🌇", `Selamat sore, ${NAMA_PEMILIK}!`]
    : ["🌙", `Selamat malam, ${NAMA_PEMILIK}!`];
  const tip = TIPS[Math.floor(now / 60_000) % TIPS.length];
  return `${ikon} ${salam}\n${labelTanggal(tanggalWIB(now))} · ${jamWIB(now)} WIB\n\nMau ngapain? Pilih di bawah, atau ketik aja.\n\n💡 ${tip}`;
}

export const layarUtama = (now = Date.now()): Layar => ({
  teks: sapaan(now),
  tombol: perDua(MENU.map((k, i) => ({ teks: k.label, data: `m:${i}` }))),
});

const ISIAN_MS = 5 * 60_000;
let isian: { awalan: string; sampai: number } | undefined;

// label = "Kategori › Aksi", jadi pengganti pesan menu sesudah dipilih.
export type PilihanMenu = { layar: Layar } | { label: string; perintah: string } | { label: string; tanya: string };

// undefined = bukan tombol menu.
export function pilihTombol(data: string, now = Date.now()): PilihanMenu | undefined {
  const m = /^m(?::(\d+))?(?::(\d+))?$/.exec(data);
  if (!m) return undefined;
  const k = m[1] === undefined ? undefined : MENU[Number(m[1])];
  if (!k) return { layar: layarUtama() };
  if (m[2] === undefined) {
    const tombol = k.aksi.map((a, j) => ({ teks: a.label, data: `m:${m[1]}:${j}` }));
    return { layar: { teks: `${k.label}: mau yang mana?`, tombol: [...perDua(tombol), [{ teks: "⬅️ Kembali", data: "m" }]] } };
  }
  const a = k.aksi[Number(m[2])];
  if (!a) return { layar: layarUtama() };
  const label = `${k.label} › ${a.label}`;
  if ("perintah" in a) return { label, perintah: a.perintah };
  isian = a.awalan ? { awalan: a.awalan, sampai: now + ISIAN_MS } : undefined;
  return { label, tanya: a.tanya };
}

// Dipakai sekali oleh pesan teks berikutnya; perintah "/..." membatalkan isian.
export function pakaiIsian(teks: string, now = Date.now()): string {
  const i = isian;
  isian = undefined;
  if (!i || now > i.sampai || !teks || teks.startsWith("/")) return teks;
  return `${i.awalan} ${teks}`;
}
