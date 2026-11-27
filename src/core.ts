import { BatasTokenError, transkrip } from "./ai.ts";
import { buatBrief } from "./brief.ts";
import { chat, simpanRiwayat } from "./chat.ts";
import { db } from "./db.ts";
import { bacaJadwal, tambahJadwal } from "./jadwal.ts";
import { batal, catat, rekap } from "./keuangan.ts";
import { jawabKonfirmasi } from "./konfirmasi.ts";
import { catatKegiatan, koreksiDraft, perintahLogbook, simpanFoto } from "./logbook.ts";
import { perintahBebas } from "./niat.ts";
import { putaranRadar, teratasRadar } from "./radar.ts";
import { sambil, teksStatus } from "./status.ts";
import { teksToken } from "./token.ts";
import { tanggalWIB } from "./waktu.ts";

const HELP = `Halo! Ketik biasa saja, aku yang memilah.

💰 Keuangan
• "bensin 20rb", "orderan 45rb", "makan 15k"
• /rekap — minggu ini (/rekap bulan untuk sebulan)
• /batal — hapus catatan terakhir

📅 Jadwal
• "besok ada apa?", "tambah rapat Kamis jam 10"
• /jadwal — hari ini (bisa: besok, minggu ini, minggu depan)
• /brief — ringkasan hari ini

📝 Logbook
• "tadi ngajar Dev 3 materi routing"
• kirim foto sebagai bukti
• /logbook — catatan hari ini

📡 Radar
• /radar — 10 temuan teratas 24 jam
• /radar cek — cari sekarang

⚙️ Bot
• /status — keadaan tiap modul
• /token — pemakaian token

Pesan lain dijawab AI. /bantuan untuk lihat ini lagi.`;

const terbaru = db.prepare(`
  SELECT (SELECT max(created_at) FROM transaksi) AS uang,
         (SELECT max(created_at) FROM logbook_catatan WHERE tanggal = ?) AS log
`);

// "batal yg tadi": hapus catatan uang atau logbook hari ini, mana yang paling baru.
async function batalTerakhir(teks: string): Promise<string> {
  if (/\b(logbook|kegiatan)\b/i.test(teks)) return perintahLogbook("batal");
  if (/\b(uang|pengeluaran|pemasukan|keuangan)\b/i.test(teks)) return batal();
  const t = terbaru.get(tanggalWIB());
  return t?.log && (!t.uang || String(t.log) > String(t.uang)) ? perintahLogbook("batal") : batal();
}

// Chat AI membalas "PERINTAH: ..." kalau kalimat bebas sebenarnya minta fitur bot.
// Hanya perintah baca atau yang lewat konfirmasi; hapus data (/batal, /logbook batal) tidak boleh.
const PERINTAH_AI = /^PERINTAH:\s*`?([^`\n]+)`?\s*$/im;
const BOLEH_AI =
  /^(\/(rekap|jadwal|brief|radar|status|token|bantuan)\b|\/logbook(\s+(draft|buat|kemarin))?$|tambah jadwal\s)/i;

async function chatAtauPerintah(input: string): Promise<string> {
  const balas = await chat(input);
  const perintah = PERINTAH_AI.exec(balas)?.[1]?.trim();
  if (!perintah) return balas;
  if (!BOLEH_AI.test(perintah)) return "Itu belum bisa dijalankan lewat obrolan. Ketik /bantuan untuk lihat caranya.";
  return jawab(perintah);
}

async function jawab(input: string): Promise<string> {
  const [perintah = "", ...sisa] = input.split(/\s+/);
  const arg = sisa.join(" ").toLowerCase();
  switch (perintah.toLowerCase()) {
    case "/start":
    case "/bantuan":
      return HELP;
    case "/batal":
      return batal();
    case "/rekap":
      return rekap(arg === "bulan" ? "bulan" : "minggu");
    case "/status":
      return teksStatus();
    case "/token":
      return teksToken();
    case "/jadwal":
      return (await sambil("jadwal", "membaca kalender", () => bacaJadwal(arg || "hari ini", true))) ?? "";
    case "/brief":
      return sambil("brief", "menyusun brief", buatBrief);
    case "/logbook":
      return perintahLogbook(arg);
    case "/radar":
      if (arg === "cek") return sambil("radar", "mencari promo dan model gratis", putaranRadar);
      return teratasRadar(10) ?? "Belum ada temuan Radar dalam 24 jam.";
  }

  const konfirmasi = (await jawabKonfirmasi(input)) ?? (await koreksiDraft(input));
  if (konfirmasi) return konfirmasi;

  const bebas = perintahBebas(input);
  if (bebas?.perintah === "rekap") return rekap(bebas.periode);
  if (bebas?.perintah === "batal") return batalTerakhir(input);

  return (
    (await tambahJadwal(input)) ??
    (await catat(input)) ??
    (await catatKegiatan(input)) ??
    (await sambil("jadwal", "membaca kalender", () => bacaJadwal(input))) ??
    chatAtauPerintah(input)
  );
}

// foto berisi lebih dari satu untuk album Telegram, supaya dibalas sekali.
export type Masukan = { teks: string; foto?: Uint8Array[]; suara?: { data: Uint8Array; nama: string } };

export async function handleText(text: string): Promise<string> {
  return handlePesan({ teks: text });
}

async function proses(pesan: Masukan): Promise<string> {
  try {
    if (pesan.foto?.length) return await simpanFoto(pesan.foto, pesan.teks.trim());
    return await jawab(pesan.teks.trim());
  } catch (err) {
    if (err instanceof BatasTokenError) return err.message;
    console.error(err);
    return "Maaf, ada error. Coba lagi sebentar lagi.";
  }
}

export async function handlePesan(pesan: Masukan): Promise<string> {
  if (pesan.suara) {
    let teks: string;
    try {
      teks = await transkrip(pesan.suara.data, pesan.suara.nama);
    } catch (err) {
      console.error(err);
      if (String(err).includes("exceeds 120 seconds")) return "Pesan suaranya kepanjangan, maksimal 2 menit. Pecah jadi beberapa ya.";
      return "Maaf, pesan suaranya gagal kubaca. Coba kirim lagi atau ketik saja.";
    }
    if (!teks) return "Pesan suaranya tidak terdengar jelas. Coba ulangi ya.";
    // Transkrip ditampilkan supaya salah dengar (mis. nominal uang) langsung kelihatan.
    return `🎤 "${teks}"\n\n${await handlePesan({ teks })}`;
  }
  const balasan = await proses(pesan);
  simpanRiwayat(pesan.foto?.length ? `[kirim ${pesan.foto.length} foto] ${pesan.teks.trim()}` : pesan.teks.trim(), balasan);
  return balasan;
}
