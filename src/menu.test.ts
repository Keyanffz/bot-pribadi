import assert from "node:assert/strict";
import { test } from "node:test";
import { layarUtama, pakaiIsian, pilihTombol, sapaan } from "./menu.ts";

const cari = (label: string) => {
  const utama = layarUtama().tombol.flat();
  for (const k of utama) {
    const p = pilihTombol(k.data);
    const t = p && "layar" in p ? p.layar.tombol.flat().find((x) => x.teks === label) : undefined;
    if (t) return t.data;
  }
  throw new Error(`tombol ${label} tidak ada`);
};

test("menu: kategori membuka submenu, aksi jadi perintah, data asing ditolak", () => {
  const bot = pilihTombol("m:7");
  assert.ok(bot && "layar" in bot && bot.layar.tombol.flat().some((t) => t.data === "m"), "ada tombol kembali");
  assert.deepEqual(pilihTombol(cari("Update TK FE")), { label: "⚙️ Bot › Update TK FE", perintah: "/update tk fe" });
  for (const d of ["m", "m:99", "m:0:99"]) assert.ok("layar" in pilihTombol(d)!, d);
  for (const d of ["absen:kul:1", "m:x", "m:0:1:2", "mm"]) assert.equal(pilihTombol(d), undefined, d);
  for (const t of layarUtama().tombol.flat()) assert.ok(Buffer.byteLength(t.data) <= 64);
});

test("menu: aksi bertanya, jawaban berikutnya diberi awalan sekali saja", () => {
  assert.ok("tanya" in pilihTombol(cari("🔍 Cari info"), 0)!);
  assert.equal(pakaiIsian("promo gemini", 1000), "/cari promo gemini");
  assert.equal(pakaiIsian("promo gemini", 1000), "promo gemini", "sekali pakai");

  pilihTombol(cari("🔍 Cari lowongan"), 0);
  assert.equal(pakaiIsian("/rekap", 1000), "/rekap", "perintah membatalkan");
  assert.equal(pakaiIsian("magang web", 1000), "magang web");

  pilihTombol(cari("🔍 Cari info"), 0);
  assert.equal(pakaiIsian("telat", 6 * 60_000), "telat", "kedaluwarsa");

  pilihTombol(cari("➕ Catat transaksi"), 0);
  assert.equal(pakaiIsian("bensin 20rb", 1000), "bensin 20rb", "tanpa awalan");
});

test("sapaan /start mengikuti jam WIB", () => {
  // 2026-12-08 00:30 UTC = 07.30 WIB, 13:00 UTC = 20.00 WIB.
  assert.match(sapaan(Date.parse("2026-12-08T00:30:00Z")), /^🌤 Selamat pagi, Key!\nSelasa 8 Des · 07.30 WIB\n/);
  assert.match(sapaan(Date.parse("2026-12-08T13:00:00Z")), /Selamat malam/);
  assert.match(sapaan(Date.parse("2026-12-07T19:00:00Z")), /Masih melek/);
});
