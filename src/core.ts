import { perintahAbsen } from "./absen.ts";
import { BatasTokenError, buatGambar, transkrip } from "./ai.ts";
import { buatBrief } from "./brief.ts";
import { chat, simpanRiwayat } from "./chat.ts";
import { FITUR_SERVER } from "./config.ts";
import { CV_KEBESARAN, PANDUAN_CV, reviewCV } from "./cv.ts";
import { db } from "./db.ts";
import { bacaJadwal, tambahJadwal } from "./jadwal.ts";
import { batal, catat, rekap } from "./keuangan.ts";
import type { Tombol } from "./kirim.ts";
import { jawabKonfirmasi } from "./konfirmasi.ts";
import { catatKegiatan, koreksiDraft, perintahLogbook, simpanFoto } from "./logbook.ts";
import { cariLoker, putaranLoker, trenLoker, ubahPantau } from "./loker.ts";
import { layarUtama, pakaiIsian } from "./menu.ts";
import { MAKS_CV, mintaCatatLogbook, mintaEdit, mintaGambar, mintaRevisi, mintaReviewCV, perluKonteks, perintahBebas, perintahCV } from "./niat.ts";
import { cariInfo, putaranRadar, teratasRadar } from "./radar.ts";
import { perintahSetel } from "./setel.ts";
import { sambil, teksStatus } from "./status.ts";
import { perintahTk } from "./tk.ts";
import { teksToken } from "./token.ts";
import { teksServer } from "./vps.ts";
import { tanggalWIB } from "./waktu.ts";

const HELP_SERVER = `• /server — kondisi VPS: uptime, RAM, disk, trafik, situs hidup/mati
• /restart tk — restart container web TK (pakai konfirmasi)
• /update tk — update BE dan FE web TK (pakai konfirmasi)
• /update tk be — BE saja: backup, tarik kode, build, migrate
• /update tk fe — FE saja: tarik kode dan build
`;

const HELP = `Ketik biasa saja. Boleh kasih konteks dulu, lalu bilang apa yang kamu mau, misalnya "aku masih kuliah, coba cariin freelance frontend di Semarang yang bisa remote".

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

🔍 Cari info
• /cari <topik> — cari berita, promo, atau info 7 hari terakhir lalu dirangkum, mis. /cari promo gemini mahasiswa
• /cari <topik> | <permintaan> — mis. /cari harga iphone 17 | mana yang paling murah
• atau bilang biasa: "tolong cariin promo spotify premium"

📡 Radar (pantauan otomatis promo & model AI)
• /radar — 10 temuan teratas 24 jam
• /radar cek — pantau sekarang

💼 Lowongan
• /loker <kata kunci> — dicari lalu dirangkum AI, mis. /loker magang frontend semarang
• /loker <kata kunci> | <permintaan> — mis. /loker intern web jogja | jelaskan syaratnya
• /freelance <kata kunci> — cari freelance dan kontrak, mis. /freelance frontend semarang
• review CV — kirim PDF langsung atau foto dengan caption /cv
• /loker tren — skill, kategori posisi, dan kota teratas di Indonesia
• atau bilang biasa: "cariin magang web di semarang, yang dibayar aja"
• /loker pantau <kata kunci> — lowongan baru dikirim otomatis tiap 3 jam (pesan sendiri, terpisah dari Radar)
• /loker pantau — daftar pantau, /loker lepas <nomor>, /loker cek — cek sekarang

🎓 Absen kuliah (SiAdin)
• /absen — presensi hari ini, kehadiran per matkul, dan tombol absen kalau dosen sudah membukanya
• bot memberi tahu otomatis begitu absen dibuka (Senin–Sabtu 07.00–19.00)
• /absen riwayat — jam absen dibuka tiap pertemuan
• absen otomatis: 5 menit sebelum kuliah selesai, kalau absen dibuka dan belum kamu tekan, bot absen sendiri. /absen otomatis mati | hidup

🎨 Gambar
• "bikinin gambar kucing pakai topi" atau /gambar <deskripsi>
• edit foto: kirim foto dengan keterangan "ganti background jadi hijau"
• revisi gambar bot: reply fotonya dengan "ganti background jadi hijau"

💬 Reply
• balas (reply) pesan bot, mis. temuan Radar, lalu tanya "ini asli?"

⚙️ Bot
• /status — keadaan tiap modul
${FITUR_SERVER ? HELP_SERVER : ""}• /token — pemakaian token
• /setel — ubah pengaturan (combo per modul, batas token, kueri radar, gaya jawaban), atau bilang biasa: "radar pakai combo gemini"

Pesan lain dijawab AI. /start untuk menu pilihan, /bantuan untuk lihat ini lagi.`;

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

const PERINTAH_AI = /^PERINTAH:[ \t]+(?:`([^`\r\n]+)`|([^`\r\n]+))$/i;
const BOLEH_AI =
  /^(?:\/rekap(?: (?:minggu|bulan))?|\/jadwal(?: (?:hari ini|besok|lusa|minggu ini|minggu depan))?|\/radar(?: cek)?|\/cari .+|\/logbook(?: (?:draft|buat|kemarin))?|\/(?:brief|status|token|bantuan|cv)|\/setel(?: .+)?|\/(?:loker|magang|freelance|gambar) .+|(?:catat uang|catat logbook|tambah jadwal) .+)$/i;

async function chatAtauPerintah(pesan: Masukan): Promise<Balasan> {
  const balas = await chat(pesan.teks, pesan.kutipan, Boolean(pesan.gambarBalasan));
  const match = PERINTAH_AI.exec(balas.trim());
  const perintah = (match?.[1] ?? match?.[2])?.trim().replace(/[ \t]+/g, " ");
  if (!perintah) return { teks: balas };
  if (!BOLEH_AI.test(perintah)) return { teks: "Perintah itu perlu dijalankan langsung. Lihat caranya di /bantuan." };
  if (perintah.startsWith("/")) return proses({ teks: perintah, gambarBalasan: pesan.gambarBalasan });
  if (/^catat uang /i.test(perintah)) {
    const teks = await catat(perintah.slice("catat uang ".length), true);
    return { teks: teks ?? "Berapa nominal transaksi yang mau dicatat?" };
  }
  if (/^catat logbook /i.test(perintah)) return { teks: (await catatKegiatan(perintah)) ?? "Kegiatan apa yang mau dicatat?" };
  return { teks: (await tambahJadwal(perintah)) ?? "Acara apa yang mau ditambahkan dan kapan?" };
}

async function perintahTeks(input: string): Promise<string | undefined> {
  const tk = perintahTk(input);
  if (tk !== undefined) return tk;
  const [nama = "", ...sisa] = input.split(/\s+/);
  const perintah = nama.toLowerCase();
  const isi = sisa.join(" ");
  const arg = isi.toLowerCase();
  switch (perintah) {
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
    case "/server":
      return FITUR_SERVER ? teksServer() : undefined;
    case "/jadwal":
      return (await sambil("jadwal", "membaca kalender", () => bacaJadwal(arg || "hari ini", true))) ?? "";
    case "/brief":
      return sambil("brief", "menyusun brief", buatBrief);
    case "/logbook":
      return perintahLogbook(arg);
    case "/setel":
      return perintahSetel(isi);
    case "/cari":
      return sambil("radar", "mencari informasi", () => cariInfo(isi));
    case "/radar":
      if (arg === "cek") {
        const ringkas = await sambil("radar", "mencari promo dan model gratis", putaranRadar);
        return `${ringkas}\n\n${teratasRadar(10) ?? "Belum ada temuan bernilai dalam 24 jam."}\n\nRadar hanya memantau promo dan model AI. Untuk mencari topik lain: /cari <topik>.`;
      }
      return teratasRadar(10) ?? "Belum ada temuan Radar dalam 24 jam. Untuk mencari topik tertentu: /cari <topik>.";
    case "/loker":
    case "/freelance":
    case "/magang": {
      const [sub = "", ...kata] = arg.split(" ");
      if (perintah === "/loker" && (sub === "pantau" || sub === "lepas")) return ubahPantau(sub, kata.join(" "));
      if (perintah === "/loker" && arg === "cek")
        return sambil("loker", "memantau lowongan", putaranLoker).catch((err) => {
          console.error(err);
          return "Cek loker gagal (freehire.me tidak bisa dihubungi). Coba lagi nanti.";
        });
      return sambil("loker", "mencari lowongan", () =>
        cariLoker(perintah === "/magang" ? `magang ${isi}`.trim() : isi, perintah === "/freelance"),
      ).catch((err) => {
        console.error(err);
        return "Pencarian lowongan gagal (freehire.me tidak bisa dihubungi). Coba lagi nanti.";
      });
    }
  }
}

async function jawab(pesan: Masukan): Promise<Balasan> {
  const input = pesan.teks;
  const absen = perintahAbsen(input);
  if (absen) return absen;
  const langsung = await perintahTeks(input);
  if (langsung !== undefined) return { teks: langsung };
  const konfirmasi = (await jawabKonfirmasi(input)) ?? (await koreksiDraft(input));
  if (konfirmasi) return { teks: konfirmasi };
  const logbook = mintaCatatLogbook(input) && await catatKegiatan(input);
  if (logbook) return { teks: logbook };
  if (pesan.kutipan || pesan.gambarBalasan || perluKonteks(input)) return chatAtauPerintah(pesan);

  const bebas = perintahBebas(input);
  if (bebas?.perintah === "rekap") return { teks: rekap(bebas.periode) };
  if (bebas?.perintah === "batal") return { teks: await batalTerakhir(input) };

  const hasil =
    (await tambahJadwal(input)) ??
    (await catat(input)) ??
    (await catatKegiatan(input)) ??
    (await sambil("jadwal", "membaca kalender", () => bacaJadwal(input)));
  return hasil === undefined ? chatAtauPerintah(pesan) : { teks: hasil };
}

// foto berisi lebih dari satu untuk album Telegram, supaya dibalas sekali.
export type Masukan = {
  teks: string;
  foto?: Uint8Array[];
  suara?: { data: Uint8Array; nama: string };
  kutipan?: string;
  gambarBalasan?: () => Promise<Uint8Array>;
  dokumenCV?: { jenis: "pdf" | "foto"; ukuran?: number; unduh: () => Promise<Uint8Array> };
};
// tombol: daftar = satu tombol per baris, array bersarang = beberapa tombol per baris.
// menu = pesan menu /start, dihapus Telegram kalau Key mengirim pesan lain tanpa memilih.
export type Balasan = { teks: string; gambar?: Uint8Array; tombol?: Tombol[] | Tombol[][]; menu?: boolean };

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
    // Jawaban atas pertanyaan tombol menu ("Mau cari apa?") mendapat awalan perintahnya.
    const teks = pesan.foto?.length || pesan.dokumenCV ? pesan.teks.trim() : pakaiIsian(pesan.teks.trim());
    if (/^\/(start|menu)$/i.test(teks)) return { ...layarUtama(), menu: true };
    if (pesan.dokumenCV) {
      const { jenis, ukuran, unduh } = pesan.dokumenCV;
      if ((ukuran ?? 0) > MAKS_CV) return { teks: CV_KEBESARAN };
      let data: Uint8Array;
      try {
        data = await unduh();
      } catch {
        return { teks: "File CV gagal diunduh. Coba kirim ulang atau kompres filenya." };
      }
      return { teks: await reviewCV([data], jenis, teks) };
    }
    if (pesan.foto?.length && mintaReviewCV(teks)) return { teks: await reviewCV(pesan.foto, "foto", teks) };
    if (perintahCV(teks)) return { teks: PANDUAN_CV };
    if (pesan.foto?.length) {
      // Foto + "ganti background jadi hijau" = edit foto; foto tanpa permintaan edit tetap jadi bukti logbook.
      const edit = mintaEdit(teks);
      if (edit) return await gambar(edit, pesan.foto[0]);
      return { teks: await simpanFoto(pesan.foto, teks) };
    }
    if (pesan.gambarBalasan) {
      const edit = mintaRevisi(teks);
      if (edit) return await gambar(edit, await pesan.gambarBalasan());
    }
    const prompt = mintaGambar(teks);
    if (prompt) return await gambar(prompt);
    if (/^\/loker\s+tren$/i.test(teks)) {
      return await sambil("loker", "menghitung tren lowongan", trenLoker).catch(() => ({
        teks: "Tren lowongan gagal dibaca dari freehire. Coba lagi nanti.",
      }));
    }
    return await jawab({ ...pesan, teks });
  } catch (err) {
    if (err instanceof BatasTokenError) return { teks: err.message };
    console.error(err);
    return { teks: "Maaf, ada error. Coba lagi sebentar lagi." };
  }
}

async function tangani(pesan: Masukan): Promise<Balasan> {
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
    const b = await tangani({ ...pesan, teks, suara: undefined });
    return { ...b, teks: `🎤 "${teks}"\n\n${b.teks}` };
  }
  const balasan = await proses(pesan);
  if (pesan.dokumenCV || (pesan.foto?.length && mintaReviewCV(pesan.teks))) {
    simpanRiwayat("[mengirim CV]", "[balasan review CV]");
    return balasan;
  }
  const masuk = pesan.foto?.length ? `[kirim ${pesan.foto.length} foto] ${pesan.teks.trim()}` : pesan.teks.trim();
  const balas = pesan.kutipan ? `[membalas: ${pesan.kutipan.slice(0, 150)}] ${masuk}` : masuk;
  simpanRiwayat(balas, balasan.gambar ? `[mengirim gambar] ${balasan.teks}` : balasan.teks);
  return balasan;
}

let antrean: Promise<unknown> = Promise.resolve();

export function handlePesan(pesan: Masukan): Promise<Balasan> {
  const balasan = antrean.then(() => tangani(pesan));
  antrean = balasan.catch(() => {});
  return balasan;
}
