// Papan tombol Telegram (reply keyboard): tombol mengirim labelnya sebagai pesan biasa,
// lalu label diterjemahkan ke perintah di sini. Tombol kategori mengganti papan dengan isi kategorinya.
// Hapus data (/batal) sengaja tidak diberi tombol, supaya tidak terhapus karena salah pencet.

const KEMBALI = "⬅️ Menu utama";

const KATEGORI: Record<string, Record<string, string>> = {
  "💰 Uang": { "📊 Rekap minggu ini": "/rekap", "📊 Rekap bulan ini": "/rekap bulan" },
  "📅 Jadwal": {
    "📅 Hari ini": "/jadwal hari ini",
    "📅 Besok": "/jadwal besok",
    "📅 Minggu ini": "/jadwal minggu ini",
    "📅 Minggu depan": "/jadwal minggu depan",
    "☀️ Brief hari ini": "/brief",
  },
  "📝 Logbook": {
    "📝 Logbook hari ini": "/logbook",
    "📝 Logbook kemarin": "/logbook kemarin",
    "📝 Lihat draft": "/logbook draft",
    "📝 Susun draft": "/logbook buat",
  },
  "📡 Radar": { "📡 Temuan teratas": "/radar", "🔎 Cek radar sekarang": "/radar cek", "🔍 Cara cari info": "/cari" },
  "💼 Loker": { "📈 Tren loker": "/loker tren", "👀 Daftar pantau": "/loker pantau", "🔄 Cek pantauan": "/loker cek" },
  "🎓 Absen": { "🎓 Presensi hari ini": "/absen", "🕘 Riwayat absen": "/absen riwayat" },
  "⚙️ Bot": {
    "📟 Status bot": "/status",
    "🖥 Server": "/server",
    "🔢 Token": "/token",
    "🔁 Restart TK": "/restart tk",
    "⬆️ Update TK (BE+FE)": "/update tk",
    "⬆️ Update TK BE": "/update tk be",
    "⬆️ Update TK FE": "/update tk fe",
  },
};

const UTAMA = [Object.keys(KATEGORI).slice(0, 3), Object.keys(KATEGORI).slice(3, 6), [...Object.keys(KATEGORI).slice(6), "❓ Bantuan"]];
const PERINTAH: Record<string, string> = { "❓ Bantuan": "/bantuan", ...Object.assign({}, ...Object.values(KATEGORI)) };

const baris = (label: string[], per: number) =>
  Array.from({ length: Math.ceil(label.length / per) }, (_, i) => label.slice(i * per, i * per + per));

export type Menu = { perintah: string } | { teks: string; papan: string[][] };

export function pilihMenu(teks: string): Menu | undefined {
  if (/^\/(start|menu)$/i.test(teks) || teks === KEMBALI) return { teks: "Pilih menu di bawah, atau ketik biasa seperti biasanya.", papan: UTAMA };
  const isi = Object.hasOwn(KATEGORI, teks) ? KATEGORI[teks] : undefined;
  if (isi) return { teks: `${teks}: pilih salah satu.`, papan: [...baris(Object.keys(isi), 2), [KEMBALI]] };
  const perintah = Object.hasOwn(PERINTAH, teks) ? PERINTAH[teks] : undefined;
  return perintah ? { perintah } : undefined;
}

// Daftar di tombol "/" Telegram (setMyCommands).
export const DAFTAR_PERINTAH = [
  ["menu", "Tampilkan tombol menu"],
  ["cari", "Cari berita/promo/info terbaru: /cari <topik>"],
  ["brief", "Ringkasan hari ini"],
  ["jadwal", "Jadwal hari ini"],
  ["rekap", "Rekap uang minggu ini"],
  ["logbook", "Logbook hari ini"],
  ["absen", "Presensi kuliah hari ini"],
  ["radar", "Temuan Radar teratas"],
  ["loker", "Cari lowongan: /loker <kata kunci>"],
  ["status", "Keadaan bot"],
  ["server", "Kondisi VPS"],
  ["bantuan", "Semua perintah"],
].map(([command = "", description = ""]) => ({ command, description }));
