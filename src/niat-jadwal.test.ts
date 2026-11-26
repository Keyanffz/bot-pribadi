import assert from "node:assert/strict";
import { test } from "node:test";
import { mintaTambah } from "./niat-jadwal.ts";

test("perintah eksplisit dan pernyataan acara dianggap minta tambah", () => {
  for (const t of [
    "tambah rapat Kamis jam 10",
    "jadwalkan bimbingan besok",
    "besok aku ada janjian ketemu dengan dosen di gedung H lantai 6",
    "Jumat ada presentasi jam 13",
    "lusa ujian basis data",
  ]) assert.equal(mintaTambah(t), true, t);
});

test("pertanyaan, catatan, dan uang tidak dianggap minta tambah", () => {
  for (const t of [
    "besok ada apa?",
    "jadwal minggu ini",
    "besok ada kelas nggak",
    "tadi ngajar Dev 3 materi routing",
    "bensin 20rb",
    "halo",
  ]) assert.equal(mintaTambah(t), false, t);
});
