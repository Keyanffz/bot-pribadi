const PERINTAH =
  /^(jadwalkan\b|(tambah|tambahkan|buat|bikin|catat)\s+(jadwal|acara|rapat|deadline|event|janji|kelas|meeting|agenda)\b)|\bke kalender\b/i;

const HARI =
  /\b(besok|lusa|senin|selasa|rabu|kamis|jumat|jum'at|sabtu|hari minggu|minggu depan|tanggal \d{1,2}|tgl \d{1,2})\b/i;
const ACARA =
  /\b(janji|janjian|ketemu|bertemu|rapat|meeting|bimbingan|kelas|kuliah|ujian|uts|uas|kuis|presentasi|sidang|seminar|webinar|acara|deadline|interview|wawancara)\b/i;
const TANYA = /\?|\b(apa|apakah|kapan|berapa|gak|nggak|enggak|ga)\b/i;

// Perintah eksplisit ("tambah rapat Kamis jam 10") atau pernyataan berhari + berjenis acara
// ("besok aku ada janjian ketemu dosen"). Tetap lewat konfirmasi ya/tidak sebelum ditulis.
export function mintaTambah(teks: string): boolean {
  return PERINTAH.test(teks) || (HARI.test(teks) && ACARA.test(teks) && !TANYA.test(teks));
}
