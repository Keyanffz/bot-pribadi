import { BatasTokenError } from "./ai.ts";
import { buatBrief } from "./brief.ts";
import { chat } from "./chat.ts";
import { bacaJadwal, tambahJadwal } from "./jadwal.ts";
import { batal, catat, rekap } from "./keuangan.ts";
import { jawabKonfirmasi } from "./konfirmasi.ts";
import { catatKegiatan, koreksiDraft, perintahLogbook, simpanFoto } from "./logbook.ts";
import { putaranRadar, teratasRadar } from "./radar.ts";
import { sambil, teksStatus } from "./status.ts";
import { teksToken } from "./token.ts";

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

  return (
    (await jawabKonfirmasi(input)) ??
    (await koreksiDraft(input)) ??
    (await tambahJadwal(input)) ??
    (await catat(input)) ??
    catatKegiatan(input) ??
    (await sambil("jadwal", "membaca kalender", () => bacaJadwal(input))) ??
    chat(input)
  );
}

export type Masukan = { teks: string; foto?: Uint8Array };

export async function handleText(text: string): Promise<string> {
  return handlePesan({ teks: text });
}

export async function handlePesan(pesan: Masukan): Promise<string> {
  try {
    if (pesan.foto) return simpanFoto(pesan.foto, pesan.teks.trim());
    return await jawab(pesan.teks.trim());
  } catch (err) {
    if (err instanceof BatasTokenError) return err.message;
    console.error(err);
    return "Maaf, ada error. Coba lagi sebentar lagi.";
  }
}
