import assert from "node:assert/strict";
import { test } from "node:test";
import { banyakNominal, catatanLogbook, mintaBaca, mintaTambah, perintahBebas } from "./niat.ts";
import { parseUang } from "./parse-uang.ts";

// Urutan sama dengan core.ts (tanpa AI): perintah bebas, tambah jadwal, uang, logbook, baca jadwal.
function rute(t: string): string {
  const p = perintahBebas(t);
  if (p) return p.perintah;
  if (mintaTambah(t)) return "jadwal-tambah";
  if (parseUang(t)) return "uang";
  if (catatanLogbook(t)) return "logbook";
  if (mintaBaca(t)) return "jadwal-baca";
  return "lain";
}

// Kalimat gaya chat sehari-hari. "lain" = diteruskan ke AI (uang lewat AI atau chat).
const KASUS: [string, string][] = [
  ["bensin 20rb", "uang"],
  ["td isi bensin 20k", "uang"],
  ["abis beli kopi 18rb", "uang"],
  ["barusan makan ayam geprek 17 ribu", "uang"],
  ["narik dpt 85k hari ini", "uang"],
  ["tadi beli bensin 20rb", "uang"],
  ["jajan goceng", "lain"],
  ["makan siang 15rb sama es teh 5rb", "lain"],

  ["tadi ngajar Dev 3 materi routing", "logbook"],
  ["td ngajar dev 3 materi middleware", "logbook"],
  ["tdi bantu mahasiswa debug laravel", "logbook"],
  ["hari ini ngajar kelas dev 2 tentang migration", "logbook"],
  ["logbook: review tugas mahasiswa", "logbook"],
  ["catat logbook rapat tim", "logbook"],
  ["Hari ini tadi aku habis bimbingan sama dosen ku, lalu semua yang aku presentasikan di ACC semua", "logbook"],
  ["logbook hari ini isinya apa aja sih", "lain"],
  ["Itu udah kamu tulis di loogbok nya?", "lain"],
  ["barusan rapat sama tim bengkod bahas modul", "logbook"],

  ["tambah rapat Kamis jam 10", "jadwal-tambah"],
  ["besok aku ada janjian ketemu dengan dosen di gedung H lantai 6", "jadwal-tambah"],
  ["hmmm aku bsk ada janjian sama doesn ku jam 9 di kampus", "jadwal-tambah"],
  ["jumat ada kuis basis data jam 1", "jadwal-tambah"],
  ["ingetin besok bimbingan jam 2", "jadwal-tambah"],
  ["deadline laporan mbkm tgl 30", "jadwal-tambah"],
  ["minggu depan uts", "jadwal-tambah"],
  ["Hari ini aku mau ketemu dosen", "jadwal-tambah"],
  ["nanti sore ada rapat bengkod", "jadwal-tambah"],
  ["ntar jam 3 bimbingan", "jadwal-tambah"],

  ["besok ada apa?", "jadwal-baca"],
  ["bsk ada apa", "jadwal-baca"],
  ["jadwal minggu ini", "jadwal-baca"],
  ["bsk ada kls ga", "jadwal-baca"],
  ["hari ini ngapain aja", "jadwal-baca"],
  ["jadwalku besok apa", "jadwal-baca"],

  ["rekap dong", "rekap"],
  ["rekap bulan ini", "rekap"],
  ["brp pengeluaran minggu ini", "rekap"],
  ["batal yg tadi", "batal"],
  ["hapus catatan terakhir", "batal"],
  ["hapus jadwal rapat tadi", "jadwal-baca"], // yang penting bukan batal; tanpa rentang hari, jadwal.ts meneruskan ke chat

  ["halo", "lain"],
  ["makasih ya", "lain"],
  ["aku capek bgt hari ini", "lain"],
  ["berapa 15% dari 200rb?", "lain"],
  ["jelasin bedanya let dan const di js", "lain"],
];

test("rute pesan gaya chat", () => {
  const salah = KASUS.filter(([t, harap]) => rute(t) !== harap).map(([t, harap]) => `${t}: ${rute(t)} (harap ${harap})`);
  assert.deepEqual(salah, []);
});

test("rekap bulan dan nominal ganda", () => {
  assert.deepEqual(perintahBebas("rekap bulan ini"), { perintah: "rekap", periode: "bulan" });
  assert.equal(banyakNominal("makan siang 15rb sama es teh 5rb"), true);
  assert.equal(banyakNominal("bensin 20rb"), false);
});
