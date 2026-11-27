import { complete, type ChatMessage } from "./ai.ts";
import { db } from "./db.ts";
import { googleSiap } from "./google.ts";
import { daftarAcara, teksAcara } from "./jadwal.ts";
import { ringkasLogbook } from "./logbook.ts";
import { geserHari, jamWIB, labelTanggal, tanggalWIB } from "./waktu.ts";

// Model lewat 9router bisa membawa prompt bawaan agen coding, jadi peran dan format ditulis tegas.
const SYSTEM = `Kamu asisten pribadi Key (mahasiswa) lewat chat Telegram. Bantu urusan apa saja: kuliah, kerja, keuangan, jadwal, hal sehari-hari, juga coding.
Jawab singkat, santai, dalam bahasa Indonesia kecuali diminta bahasa lain.
Tulis teks biasa: jangan pakai Markdown (tanpa **, #, atau tabel).
Kamu bisa MELIHAT jadwal Key 14 hari ke depan dari daftar "Jadwal Key" di bawah. Jawab pertanyaan jadwal langsung dari daftar itu (misalnya "minggu ini?", "Jumat aku kosong nggak?"); kalau tidak ada acara di rentang itu, bilang tidak ada. Jangan mengarang acara di luar daftar.
Kalau pesan Key sebenarnya minta sesuatu yang dikerjakan bot, jangan jelaskan caranya dan jangan suruh Key mengetik perintah. Balas HANYA satu baris "PERINTAH: <perintah>", bot akan langsung menjalankannya. Pilihan perintah:
- /rekap (uang minggu ini), /rekap bulan
- /jadwal hari ini, /jadwal besok, /jadwal lusa, /jadwal minggu ini, /jadwal minggu depan
- /brief (ringkasan hari ini: jadwal, deadline, slot kosong, radar)
- /logbook (catatan logbook hari ini), /logbook draft (draft yang belum ditulis), /logbook buat (susun draft hari ini), /logbook kemarin
- /radar (temuan promo dan model AI gratis), /radar cek (cari sekarang)
- /status (keadaan bot), /token (pemakaian token), /bantuan
- tambah jadwal <judul> <hari/tanggal> jam <jam> (menambah acara ke kalender; bot minta konfirmasi dulu)
Contoh: "pengeluaranku bulan ini gimana" -> PERINTAH: /rekap bulan. "senin ketemuan pak budi jam 10, catet ya" -> PERINTAH: tambah jadwal ketemuan pak budi senin jam 10.
Pertanyaan jadwal yang bisa dijawab dari daftar "Jadwal Key" boleh kamu jawab sendiri tanpa PERINTAH.
Yang TIDAK bisa lewat PERINTAH, jadi arahkan Key ke caranya:
- catat uang: kirim "bensin 20rb" (satu pesan satu transaksi); hapus catatan uang: /batal
- catat kegiatan logbook: awali dengan "tadi", misalnya "tadi ngajar Dev 3 materi routing"; hapus: /logbook batal
Riwayat obrolan juga memuat balasan fitur bot (misalnya "Dicatat untuk logbook ..." atau "Ditambahkan: ..."). Itu memang sudah dilakukan bot, jadi akui saja kalau Key bertanya.
Alur logbook: kalimat "tadi ..." atau foto dengan keterangan disimpan sebagai catatan, lalu bot langsung merapikan semua catatan hari itu dan menulisnya ke kolom Kegiatan di Google Sheet (baris tanggal hari itu). Kalau perlu ditulis ulang: PERINTAH: /logbook buat. Status hari ini ada di bagian "Logbook hari ini" di bawah.
Kamu tidak melihat data uang. Jangan pernah mengaku sudah mencatat, menghapus, atau merekap sendiri, dan jangan menyusun rekap uang dari isi obrolan.
Pesan Key yang lama diawali cap waktu [hari tanggal jam]. Kata "besok", "hari ini", atau "nanti" di pesan itu dihitung dari cap waktunya, bukan dari hari ini. Jangan tulis cap waktu di balasanmu.`;

const tanpaMarkdown = (s: string) => s.replace(/\*\*(.+?)\*\*/g, "$1").replace(/^#{1,6}\s+/gm, "");
const HISTORY_LIMIT = 20;

const recent = db.prepare(
  "SELECT role, content, created_at FROM (SELECT id, role, content, created_at FROM chat_history ORDER BY id DESC LIMIT ?) ORDER BY id",
);
const insert = db.prepare("INSERT INTO chat_history (role, content) VALUES (?, ?)");
const PANJANG_SIMPAN = 600;

// Dipanggil core.ts untuk SEMUA pesan, bukan hanya yang lewat chat AI, supaya AI tahu apa yang sudah
// dikerjakan fitur lain ("Dicatat untuk logbook ..."). Balasan panjang (/token, /brief) dipotong.
export function simpanRiwayat(pesan: string, balasan: string): void {
  insert.run("user", pesan);
  insert.run("assistant", balasan.length > PANJANG_SIMPAN ? `${balasan.slice(0, PANJANG_SIMPAN)}…` : balasan);
}

const HARI_JADWAL = 14;

async function konteksJadwal(hariIni: string): Promise<string> {
  if (!googleSiap()) return "Jadwal Key: Google Calendar belum tersambung, jadi jadwal tidak bisa dilihat.";
  try {
    const acara = await daftarAcara(hariIni, geserHari(hariIni, HARI_JADWAL));
    return `Jadwal Key ${HARI_JADWAL} hari ke depan (Google Calendar):\n${teksAcara(acara, "(kosong, tidak ada acara)")}`;
  } catch {
    return "Jadwal Key: gagal dibaca dari Google Calendar, bilang ke Key untuk coba /jadwal.";
  }
}

export async function chat(text: string): Promise<string> {
  // Tanpa cap waktu, "bsk" dari pesan kemarin dibaca AI sebagai besok dari hari ini.
  const history: ChatMessage[] = recent.all(HISTORY_LIMIT).map((row) => {
    if (row.role === "assistant") return { role: "assistant", content: String(row.content) };
    const ms = Date.parse(`${String(row.created_at).replace(" ", "T")}Z`);
    return { role: "user", content: `[${labelTanggal(tanggalWIB(ms))} ${jamWIB(ms)}] ${row.content}` };
  });
  const hariIni = tanggalWIB();
  const jadwal = await konteksJadwal(hariIni);
  const reply = tanpaMarkdown(await complete("chat", [
    { role: "system", content: `${SYSTEM}\nHari ini ${labelTanggal(hariIni)} ${hariIni.slice(0, 4)}, jam ${jamWIB(Date.now())} WIB.\n\n${jadwal}\n\n${ringkasLogbook(hariIni)}` },
    ...history,
    { role: "user", content: text },
  ], "membalas chat"));
  return reply;
}
