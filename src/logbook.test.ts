import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

// logbook.ts membaca config dan membuka database saat di-import: isi nilai palsu dan DB sementara.
process.env.TELEGRAM_TOKEN ??= "uji";
process.env.TELEGRAM_OWNER_CHAT_ID ??= "1";
process.env.DB_PATH = join(tmpdir(), `uji-logbook-${process.pid}.sqlite`);
process.env.AI_KEY_LOGBOOK = "uji";
process.env.LOGBOOK_MULAI = "2026-11-23";
const { cariBaris, namaFoto } = await import("./logbook.ts");
const { db } = await import("./db.ts");
const { setPengirim } = await import("./kirim.ts");
const { putar } = await import("./penjadwal.ts");

test("nama file foto dokumentasi", () => {
  assert.equal(namaFoto("2026-11-27", 1, "tadi rapat sama dosen bahas progres"), "Dokumentasi Jumat 27 Nov - Rapat sama dosen bahas progres.jpg");
  assert.equal(namaFoto("2026-11-27", 2, "(foto) revisi bab 3/4: tabel"), "Dokumentasi Jumat 27 Nov - Revisi bab 3 4 tabel (2).jpg");
  assert.equal(namaFoto("2026-11-27", 3, ""), "Dokumentasi Jumat 27 Nov (3).jpg");
  const panjang = namaFoto("2026-11-27", 1, "rapat koordinasi mingguan tim bengkel koding bersama dosen pembimbing lapangan dan mitra");
  assert.ok(panjang.length < 100 && !panjang.includes("  ") && panjang.endsWith(".jpg"), panjang);
});

test("cari baris tanggal di sheet yang sudah disiapkan per minggu", () => {
  const isi = [
    ["Minggu", "Hari/Tanggal", "Kegiatan", "Dokumentasi"],
    ["10", "Senin, 16 November 2026", "Expo"],
    ["", "Jumat, 20 November 2026", "Bimbingan Pertama"],
    ["11", "Senin, 23 November 2026"],
    ["", "Selasa, 24 November 2026"],
    ["", "Jumat, 27 November 2026"],
  ];
  assert.deepEqual(cariBaris(isi, "2026-11-27"), { baris: 5, awalMinggu: 3 });
  assert.deepEqual(cariBaris(isi, "2026-11-23"), { baris: 3, awalMinggu: 3 });
  assert.equal(cariBaris(isi, "2026-11-28"), undefined);
  assert.deepEqual(cariBaris([["Tanggal", "Kegiatan"], ["2026-11-27", ""]], "2026-11-27"), { baris: 1, awalMinggu: 1 });
});

test("rekap mingguan: Senin jam 10, merangkum Senin sampai Minggu sebelumnya", async (t) => {
  const simpan = db.prepare("INSERT INTO logbook_draft (tanggal, isi, status) VALUES (?, '{}', 'draft')");
  for (const tanggal of ["2026-11-29", "2026-11-30", "2026-12-05", "2026-12-06", "2026-12-07"]) simpan.run(tanggal);
  let bahan = "";
  t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
    bahan = JSON.parse(String(init?.body)).messages.at(-1).content;
    return Response.json({ choices: [{ message: { content: "isi rekap" } }] });
  });
  const terkirim: string[] = [];
  setPengirim(async (teks) => void terkirim.push(teks));
  let sekarang = 0;
  t.mock.method(Date, "now", () => sekarang);
  const pada = (waktu: string) => putar((sekarang = Date.parse(`${waktu}+07:00`)));

  await pada("2026-12-04T17:00:00");
  await pada("2026-12-07T09:59:00");
  assert.equal(terkirim.length, 0);
  await pada("2026-12-07T10:00:00");
  await pada("2026-12-07T10:01:00");
  assert.deepEqual(terkirim, ["Kegiatan Minggu ke-2\n\nisi rekap"]);
  assert.deepEqual(bahan.match(/^\d{4}-\d{2}-\d{2}/gm), ["2026-11-30", "2026-12-05", "2026-12-06"]);
});
