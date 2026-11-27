import assert from "node:assert/strict";
import { test } from "node:test";
import { mungkinUang, parseUang } from "./parse-uang.ts";

test("contoh dari spesifikasi", () => {
  assert.deepEqual(parseUang("bensin 20rb"), { jenis: "keluar", jumlah: 20_000, kategori: "bensin", keterangan: "bensin" });
  assert.deepEqual(parseUang("orderan 45rb"), { jenis: "masuk", jumlah: 45_000, kategori: "ojol", keterangan: "orderan" });
  assert.deepEqual(parseUang("makan 15k"), { jenis: "keluar", jumlah: 15_000, kategori: "makan", keterangan: "makan" });
});

test("variasi penulisan jumlah", () => {
  const jumlah = (t: string) => parseUang(t)?.jumlah;
  assert.equal(jumlah("bensin 20 rb"), 20_000);
  assert.equal(jumlah("bensin Rp20.000"), 20_000);
  assert.equal(jumlah("bensin rp 20.000"), 20_000);
  assert.equal(jumlah("bensin 20000"), 20_000);
  assert.equal(jumlah("gaji 1,5jt"), 1_500_000);
  assert.equal(jumlah("gaji 2 juta"), 2_000_000);
  assert.equal(jumlah("kopi 7.5k"), 7_500);
  assert.equal(jumlah("15rb nasi padang"), 15_000);
});

test("kategori dan jenis", () => {
  assert.equal(parseUang("tip customer 5rb")?.kategori, "ojol");
  assert.equal(parseUang("ganti oli 45rb")?.kategori, "motor");
  assert.equal(parseUang("beli buku 30rb")?.kategori, "lainnya");
  assert.equal(parseUang("beli buku 30rb")?.jenis, "keluar");
  assert.equal(parseUang("dapat transfer ibu 100rb")?.jenis, "masuk");
});

test("bukan catatan keuangan", () => {
  assert.equal(parseUang("halo apa kabar"), undefined);
  assert.equal(parseUang("harga bensin 10rb?"), undefined);
  assert.equal(parseUang("bensin 20rb makan 15k"), undefined);
  assert.equal(parseUang("rapat jam 10"), undefined);
  assert.equal(parseUang("20rb"), undefined);
  assert.equal(parseUang("ini kalimat yang terlalu panjang untuk catatan bensin 20rb tadi"), undefined);
});

test("petunjuk untuk cadangan AI", () => {
  assert.equal(mungkinUang("tadi beli bensin dua puluh ribu"), true);
  assert.equal(mungkinUang("habis goceng buat parkir"), true);
  assert.equal(mungkinUang("jelaskan HTTP 404"), false);
  assert.equal(mungkinUang("berapa 15k dollar ke rupiah?"), false);
});

test("mungkinUang mengenali nominal yang menempel ke angka", () => {
  assert.equal(mungkinUang("makan siang 15rb sama es teh 5rb"), true);
  assert.equal(mungkinUang("habis 2jt buat servis motor sama ganti ban kemarin sore"), true);
  assert.equal(mungkinUang("berapa 15% dari 200rb?"), false);
  assert.equal(mungkinUang("halo"), false);
});
