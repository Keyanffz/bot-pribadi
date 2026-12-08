// Aturan "maksud pesan" tanpa AI. Dites di niat.test.ts dengan kalimat gaya chat sehari-hari.

const PERINTAH_JADWAL =
  /^(jadwalkan\b|ingetin\b|ingatkan\b|(tambah|tambahkan|buat|bikin|catat)\s+(jadwal|acara|rapat|deadline|event|janji|kelas|meeting|agenda)\b)|\bke kalender\b/i;
const HARI =
  /\b(besok|bsk|besuk|bsok|lusa|lsa|senin|selasa|rabu|kamis|jumat|jum'at|sabtu|hari minggu|minggu depan|tanggal \d{1,2}|tgl \d{1,2})\b/i;
// "hari ini" saja juga dipakai logbook ("hari ini ngajar kelas dev 2"), jadi harus ada penanda rencana.
const NANTI = /\b(nanti|ntar|nnti|entar)\b|\b(hari ini|pagi ini|siang ini|sore ini|malam ini)\b.*\b(mau|akan|ada)\b/i;
const ACARA =
  /\b(janji|janjian|ketemu|bertemu|rapat|meeting|bimbingan|kelas|kls|kuliah|matkul|ujian|uts|uas|kuis|quiz|presentasi|sidang|seminar|webinar|acara|deadline|interview|wawancara)\b/i;
const TANYA = /\?|\b(apa|apakah|kapan|berapa|brp|gak|nggak|enggak|ga|ngapain)\b/i;
const BACA_JADWAL = /jadwal|agenda|\bada apa\b|\bngapain\b|\bkegiatan apa\b|\bdeadline\b/i;

// Perintah eksplisit ("tambah rapat Kamis jam 10") atau pernyataan berhari + berjenis acara
// ("besok aku ada janjian ketemu dosen"). Tetap lewat konfirmasi ya/tidak sebelum ditulis.
export function mintaTambah(teks: string): boolean {
  return PERINTAH_JADWAL.test(teks) || ((HARI.test(teks) || NANTI.test(teks)) && ACARA.test(teks) && !TANYA.test(teks));
}

// Rentang harinya dicek terpisah di jadwal.ts.
export function mintaBaca(teks: string): boolean {
  return BACA_JADWAL.test(teks) || (TANYA.test(teks) && ACARA.test(teks));
}

// "logbook:" wajib pakai titik dua, supaya "logbook hari ini isinya apa?" tidak ikut tercatat.
const LOG_AWALAN = /^((logbook|kegiatan)\s*:|log\s*:|catat\s+(logbook|kegiatan)\b)/i;
const LOG_TADI = /^(tadi|td|tdi)\s/i;
const LOG_LAMPAU = /^(barusan|abis|habis|hari ini|pagi ini|pagi tadi|siang ini|siang tadi|sore ini|sore tadi)\s/i;
const KEGIATAN =
  /\b(ngajar|mengajar|bantu|bantuin|membantu|rapat|meeting|review|koreksi|ngoreksi|menilai|asistensi|mentoring|bimbingan|diskusi|presentasi|debug|ngoding|coding|ngerjain|mengerjakan|nyiapin|menyiapkan|bikin|membuat|belajar|riset|nulis|menulis|dokumentasi|deploy)\b/i;
const RUJUK_OBROLAN = /^(?:tadi|td|tdi)\s+(?:(?:(?:yang|yg)\s+)?(?:kamu|lu|lo|kau)|(?:soal\s+)?(?:yang|yg)\s+(?:pertama|kedua|ketiga|terakhir|itu|ini|sebelumnya)|apa|gimana|kenapa|kok|maksudnya)\b/i;

export function perluKonteks(teks: string): boolean {
  return teks.length > 120 || RUJUK_OBROLAN.test(teks) || /[.!?]\s+\S|\n\s*\S/.test(teks)
    || /^(?:(?:kalau|kalo)\s+)?(?:yang|yg|opsi|pilihan|nomor)\s/i.test(teks)
    || /[,;]\s*(?:tolong|coba|terus|lalu|sekarang|cari(?:in|kan)?|bikin(?:in)?|buat(?:in|kan)?|catat)\b/i.test(teks)
    || /\b(?:loker|lowongan|magang|internship|freelance|radar|cv|berita|cari(?:in|kan))\b/i.test(teks);
}

export const mintaCatatLogbook = (teks: string): boolean => LOG_AWALAN.test(teks);

// Uang dicek lebih dulu di core.ts, jadi "tadi beli bensin 20rb" tetap masuk keuangan.
export function catatanLogbook(teks: string): boolean {
  if (mintaCatatLogbook(teks)) return true;
  if (teks.endsWith("?") || RUJUK_OBROLAN.test(teks)) return false;
  return LOG_TADI.test(teks) || (LOG_LAMPAU.test(teks) && KEGIATAN.test(teks));
}

export type PerintahBebas = { perintah: "rekap"; periode: "minggu" | "bulan" } | { perintah: "batal" };

const REKAP = /^rekap(an)?\b/i;
const SOAL_UANG = /\b(pengeluaran|pemasukan|keuangan|duit|uang|jajan)\b/i;
const MINTA_ANGKA = /\?|\b(brp|berapa|total|rekap)\b/i;
// Hanya objek umum ("yg tadi", "catatan terakhir"), supaya "hapus jadwal rapat tadi" tidak ikut.
const BATAL =
  /^(batal|batalin|batalkan|hapus|undo)\s+((yg|yang|catatan|data|transaksi|uang|pengeluaran|pemasukan|logbook|kegiatan)\s+){0,3}(tadi|terakhir|barusan)\b/i;

// Kalimat yang maksudnya sama dengan /rekap atau /batal.
export function perintahBebas(teks: string): PerintahBebas | undefined {
  if (REKAP.test(teks) || (SOAL_UANG.test(teks) && MINTA_ANGKA.test(teks) && !/\d/.test(teks)))
    return { perintah: "rekap", periode: /\bbulan\b/i.test(teks) ? "bulan" : "minggu" };
  if (BATAL.test(teks)) return { perintah: "batal" };
  return undefined;
}

const MINTA_GAMBAR =
  /^(\/gambar\b|(tolong\s+|coba\s+|bisa\s+|boleh\s+)*(bikin|bikinin|buat|buatin|buatkan|generate|gambarin|gambarkan|lukis|lukiskan)\s+(aku\s+|saya\s+|dong\s+)*(sebuah\s+|satu\s+)?(gambar|foto|ilustrasi|logo|poster|image|wallpaper|stiker)\b|(gambarin|gambarkan|lukiskan)\s)/i;

// Keterangan foto yang minta foto itu diubah ("ganti background jadi hijau"), bukan catatan logbook.
const MINTA_EDIT = /^(tolong\s+|coba\s+|bisa\s+|boleh\s+)*(edit|editin|revisi|ubah|ubahin|ganti|gantiin|jadiin|jadikan|hapus|hilangkan|hilangin|tambahin|tambahkan|warnain|warnai|perbaiki|benerin|bikin ulang|buat ulang)\s/i;
const EDIT_LANJUTAN = /^(?:(?:yang\s+)?(?:ini|itu|tadi)[,\s]+)?(?:lebih\s+|kurangin\s+|(?:dibuat|dibikin)\s+(?:lebih|jadi)\s+|(?:background|latar|warna)(?:nya)?\s+jadi\s+)/i;

export function mintaEdit(teks: string): string | undefined {
  return mintaGambar(teks) ?? (MINTA_EDIT.test(teks) ? teks.trim() : undefined);
}

export function mintaRevisi(teks: string): string | undefined {
  return mintaEdit(teks) ?? (!teks.endsWith("?") && EDIT_LANJUTAN.test(teks) ? teks : undefined);
}

// "bikinin gambar kucing pakai topi" -> kalimat utuh jadi prompt (model gambar paham bahasa Indonesia).
export function mintaGambar(teks: string): string | undefined {
  if (!MINTA_GAMBAR.test(teks)) return undefined;
  const prompt = teks.replace(/^\/gambar\b/i, "").trim();
  return prompt || undefined;
}

export const MAKS_CV = 10 * 1024 * 1024;
export const perintahCV = (teks: string): boolean => /^\/cv(?:@\w+)?(?:\s|$)/i.test(teks.trim());
export const mintaReviewCV = (teks: string): boolean =>
  perintahCV(teks) || /\b(?:review|cek|nilai|ulas|kritik|koreksi)\s+(?:isi\s+)?(?:cv|r[eé]sum[eé])\b/i.test(teks);
export const jenisDokumenCV = (mime = "", nama = "", teks = ""): "pdf" | "foto" | undefined => {
  if (mime === "application/pdf" || /\.pdf$/i.test(nama)) return "pdf";
  if (mintaReviewCV(teks) && (/^image\/(jpeg|png|webp)$/i.test(mime) || /\.(jpe?g|png|webp)$/i.test(nama))) return "foto";
};
