import { BatasTokenError, buatGambar, transkrip } from "./ai.ts";
import { buatBrief } from "./brief.ts";
import { chat, simpanRiwayat } from "./chat.ts";
import { db } from "./db.ts";
import { bacaJadwal, tambahJadwal } from "./jadwal.ts";
import { batal, catat, rekap } from "./keuangan.ts";
import { jawabKonfirmasi } from "./konfirmasi.ts";
import { catatKegiatan, koreksiDraft, perintahLogbook, simpanFoto } from "./logbook.ts";
import { cariLoker, putaranLoker, ubahPantau } from "./loker.ts";
import { mintaEdit, mintaGambar, perintahBebas } from "./niat.ts";
import { putaranRadar, teratasRadar } from "./radar.ts";
import { perintahSetel } from "./setel.ts";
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

💼 Lowongan
• /loker <kata kunci> — dicari lalu dirangkum AI, mis. /loker magang frontend semarang
• /loker <kata kunci> | <permintaan> — mis. /loker intern web jogja | jelaskan syaratnya
• atau bilang biasa: "cariin magang web di semarang, yang dibayar aja"
• /loker pantau <kata kunci> — lowongan baru dikirim otomatis tiap 3 jam (pesan sendiri, terpisah dari Radar)
• /loker pantau — daftar pantau, /loker lepas <nomor>, /loker cek — cek sekarang

🎨 Gambar
• "bikinin gambar kucing pakai topi" atau /gambar <deskripsi>
• edit foto: kirim foto dengan keterangan "ganti background jadi hijau"

💬 Reply
• balas (reply) pesan bot, mis. temuan Radar, lalu tanya "ini asli?"

⚙️ Bot
• /status — keadaan tiap modul
• /token — pemakaian token
• /setel — ubah pengaturan (combo per modul, batas token, kueri radar, gaya jawaban), atau bilang biasa: "radar pakai combo gemini"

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
  /^(\/(rekap|jadwal|brief|radar|loker|status|token|bantuan|setel)\b|\/logbook(\s+(draft|buat|kemarin))?$|tambah jadwal\s)/i;

async function chatAtauPerintah(input: string, kutipan?: string): Promise<string> {
  const balas = await chat(input, kutipan);
  const perintah = PERINTAH_AI.exec(balas)?.[1]?.trim();
  if (!perintah) return balas;
  if (!BOLEH_AI.test(perintah)) return "Itu belum bisa dijalankan lewat obrolan. Ketik /bantuan untuk lihat caranya.";
  return jawab(perintah);
}

async function jawab(input: string, kutipan?: string): Promise<string> {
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
    case "/setel":
      return perintahSetel(sisa.join(" "));
    case "/radar":
      if (arg === "cek") return sambil("radar", "mencari promo dan model gratis", putaranRadar);
      return teratasRadar(10) ?? "Belum ada temuan Radar dalam 24 jam.";
    case "/loker":
    case "/magang": {
      const [sub = "", ...kata] = arg.split(" ");
      if (perintah.toLowerCase() === "/loker" && (sub === "pantau" || sub === "lepas")) return ubahPantau(sub, kata.join(" "));
      if (perintah.toLowerCase() === "/loker" && arg === "cek")
        return sambil("loker", "memantau lowongan", putaranLoker).catch((err) => {
          console.error(err);
          return "Cek loker gagal (freehire.me tidak bisa dihubungi). Coba lagi nanti.";
        });
      return sambil("loker", "mencari lowongan", () =>
        cariLoker(perintah.toLowerCase() === "/magang" ? `magang ${arg}`.trim() : arg),
      ).catch((err) => {
        console.error(err);
        return "Pencarian lowongan gagal (freehire.me tidak bisa dihubungi). Coba lagi nanti.";
      });
    }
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
    chatAtauPerintah(input, kutipan)
  );
}

// foto berisi lebih dari satu untuk album Telegram, supaya dibalas sekali.
// kutipan: isi pesan yang di-reply Key, hanya dipakai chat AI (fitur lain tetap membaca teks Key saja).
export type Masukan = { teks: string; foto?: Uint8Array[]; suara?: { data: Uint8Array; nama: string }; kutipan?: string };
export type Balasan = { teks: string; gambar?: Uint8Array };

export async function handleText(text: string): Promise<string> {
  return (await handlePesan({ teks: text })).teks;
}

async function gambar(prompt: string, asal?: Uint8Array): Promise<Balasan> {
  try {
    return { teks: `🎨 ${prompt}`.slice(0, 1000), gambar: await buatGambar(prompt, asal) };
  } catch (err) {
    console.error(err);
    if (err instanceof Error && err.message.includes("safety system"))
      return { teks: "Ditolak filter keamanan model gambar, jadi tidak bisa dibuat." };
    return { teks: `Maaf, gambarnya gagal ${asal ? "diedit" : "dibuat"}. Coba lagi atau ubah deskripsinya.` };
  }
}

async function proses(pesan: Masukan): Promise<Balasan> {
  try {
    if (pesan.foto?.length) {
      // Foto + "ganti background jadi hijau" = edit foto; foto tanpa permintaan edit tetap jadi bukti logbook.
      const edit = mintaEdit(pesan.teks.trim());
      if (edit) return await gambar(edit, pesan.foto[0]);
      return { teks: await simpanFoto(pesan.foto, pesan.teks.trim()) };
    }
    const prompt = mintaGambar(pesan.teks.trim());
    if (prompt) return await gambar(prompt);
    return { teks: await jawab(pesan.teks.trim(), pesan.kutipan) };
  } catch (err) {
    if (err instanceof BatasTokenError) return { teks: err.message };
    console.error(err);
    return { teks: "Maaf, ada error. Coba lagi sebentar lagi." };
  }
}

export async function handlePesan(pesan: Masukan): Promise<Balasan> {
  if (pesan.suara) {
    let teks: string;
    try {
      teks = await transkrip(pesan.suara.data, pesan.suara.nama);
    } catch (err) {
      console.error(err);
      if (String(err).includes("exceeds 120 seconds")) return { teks: "Pesan suaranya kepanjangan, maksimal 2 menit. Pecah jadi beberapa ya." };
      return { teks: "Maaf, pesan suaranya gagal kubaca. Coba kirim lagi atau ketik saja." };
    }
    if (!teks) return { teks: "Pesan suaranya tidak terdengar jelas. Coba ulangi ya." };
    // Transkrip ditampilkan supaya salah dengar (mis. nominal uang) langsung kelihatan.
    const b = await handlePesan({ teks, kutipan: pesan.kutipan });
    return { ...b, teks: `🎤 "${teks}"\n\n${b.teks}` };
  }
  const balasan = await proses(pesan);
  const masuk = pesan.foto?.length ? `[kirim ${pesan.foto.length} foto] ${pesan.teks.trim()}` : pesan.teks.trim();
  const balas = pesan.kutipan ? `[membalas: ${pesan.kutipan.slice(0, 150)}] ${masuk}` : masuk;
  simpanRiwayat(balas, balasan.gambar ? `[mengirim gambar] ${balasan.teks}` : balasan.teks);
  return balasan;
}
