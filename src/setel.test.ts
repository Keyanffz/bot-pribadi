import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.TELEGRAM_TOKEN ??= "uji";
process.env.TELEGRAM_OWNER_CHAT_ID ??= "1";
process.env.DB_PATH = join(tmpdir(), `uji-setel-${process.pid}.sqlite`);
process.env.AI_MODEL = "gpt";
const { perintahSetel, parseSetel, terapkanRadar } = await import("./setel.ts");
const { jawabKonfirmasi } = await import("./konfirmasi.ts");
const { aiModel, batasToken } = await import("./config.ts");

test("setel model radar lewat konfirmasi, lalu batal", async () => {
  assert.equal(aiModel("radar"), "gpt");
  assert.match(perintahSetel("model radar gemini"), /Ubah pengaturan/);
  assert.equal(aiModel("radar"), "gpt", "belum berubah sebelum ya");
  assert.match((await jawabKonfirmasi("ya")) ?? "", /Disimpan/);
  assert.equal(aiModel("radar"), "gemini");
  assert.equal(aiModel("chat"), "gpt");
  assert.match(perintahSetel("batal"), /Dikembalikan/);
  assert.equal(aiModel("radar"), "gpt");
});

test("batas token dan nilai yang ditolak", async () => {
  perintahSetel("batas radar 300rb");
  await jawabKonfirmasi("ya");
  assert.equal(batasToken("radar"), 300_000);
  assert.equal(typeof parseSetel("model radar gemini; rm -rf /"), "string");
  assert.equal(typeof parseSetel("key radar abc"), "string");
  assert.equal(typeof parseSetel("radar selang 5"), "string");
});

test("perubahan radar ditumpuk di atas radar.json", () => {
  const c = { selangMenit: 30, hackerNews: { kueri: ["a"] }, berita: { id: ["promo"], en: [] }, sosmed: { x: ["lama"], threads: [] } };
  const h = terapkanRadar(c, { tambah: { x: ["baru"] }, hapus: { x: ["LAMA"], id: ["promo"] }, selangMenit: 60 });
  assert.deepEqual(h.sosmed.x, ["baru"]);
  assert.deepEqual(h.berita.id, []);
  assert.equal(h.selangMenit, 60);
  assert.deepEqual(h.hackerNews.kueri, ["a"]);
});
