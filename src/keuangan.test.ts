import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.TELEGRAM_TOKEN ??= "uji";
process.env.TELEGRAM_OWNER_CHAT_ID ??= "1";
process.env.DB_PATH = join(tmpdir(), `uji-keuangan-${process.pid}.sqlite`);
const { bacaDaftar } = await import("./keuangan.ts");

test("jawaban AI berisi beberapa transaksi", () => {
  const hasil = bacaDaftar({
    transaksi: [
      { jenis: "masuk", jumlah: 50_000, kategori: "gaji", keterangan: "uang saku" },
      { jenis: "keluar", jumlah: 15_000, kategori: "ngawur", keterangan: "bayar kas" },
      { jenis: "keluar", jumlah: 0, kategori: "makan", keterangan: "nol" },
    ],
  });
  assert.deepEqual(hasil, [
    { jenis: "masuk", jumlah: 50_000, kategori: "gaji", keterangan: "uang saku" },
    { jenis: "keluar", jumlah: 15_000, kategori: "lainnya", keterangan: "bayar kas" },
  ]);
  assert.deepEqual(bacaDaftar({ transaksi: [] }), []);
  assert.deepEqual(bacaDaftar(undefined), []);
});
