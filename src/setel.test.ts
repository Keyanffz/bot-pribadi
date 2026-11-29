import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.TELEGRAM_TOKEN ??= "uji";
process.env.TELEGRAM_OWNER_CHAT_ID ??= "1";
process.env.DB_PATH = join(tmpdir(), `uji-setel-${process.pid}.sqlite`);
process.env.AI_MODEL = "gpt";
const { perintahSetel, parseSetel, terapkanRadar, cekModel } = await import("./setel.ts");
const { jawabKonfirmasi } = await import("./konfirmasi.ts");
const { aiModel, batasToken } = await import("./config.ts");

test("setel model radar lewat konfirmasi, lalu batal", async () => {
  assert.equal(aiModel("radar"), "gpt");
  assert.match(await perintahSetel("model radar gemini"), /Ubah pengaturan/);
  assert.equal(aiModel("radar"), "gpt", "belum berubah sebelum ya");
  assert.match((await jawabKonfirmasi("ya")) ?? "", /Disimpan/);
  assert.equal(aiModel("radar"), "gemini");
  assert.equal(aiModel("chat"), "gpt");
  assert.match(await perintahSetel("batal"), /Dikembalikan/);
  assert.equal(aiModel("radar"), "gpt");
});

test("batas token dan nilai yang ditolak", async () => {
  await perintahSetel("batas radar 300rb");
  await jawabKonfirmasi("ya");
  assert.equal(batasToken("radar"), 300_000);
  assert.equal(typeof parseSetel("model radar gemini; rm -rf /"), "string");
  assert.equal(typeof parseSetel("key radar abc"), "string");
  assert.equal(typeof parseSetel("radar selang 5"), "string");
});

test("model yang tidak ada di 9router ditolak dengan saran", async () => {
  process.env.AI_KEY_CHAT ??= "uji";
  const asli = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ data: [{ id: "cx/gpt-6-luna" }, { id: "cx/gpt-6-luna[1m]" }, { id: "gpt" }] }))) as typeof fetch;
  try {
    assert.match((await cekModel("chat", "luna")) ?? "", /tidak ada.*\n.*cx\/gpt-6-luna$/s);
    assert.equal(await cekModel("chat", "cx/gpt-6-luna"), undefined);
    assert.match(await perintahSetel("model chat luna"), /tidak ada/);
  } finally {
    globalThis.fetch = asli;
  }
});

test("perubahan radar ditumpuk di atas radar.json", () => {
  const c = { selangMenit: 30, hackerNews: { kueri: ["a"] }, berita: { id: ["promo"], en: [] }, sosmed: { x: ["lama"], threads: [] } };
  const h = terapkanRadar(c, { tambah: { x: ["baru"] }, hapus: { x: ["LAMA"], id: ["promo"] }, selangMenit: 60 });
  assert.deepEqual(h.sosmed.x, ["baru"]);
  assert.deepEqual(h.berita.id, []);
  assert.equal(h.selangMenit, 60);
  assert.deepEqual(h.hackerNews.kueri, ["a"]);
});
