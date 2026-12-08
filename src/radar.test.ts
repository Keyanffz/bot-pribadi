import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.TELEGRAM_TOKEN ??= "uji";
process.env.TELEGRAM_OWNER_CHAT_ID ??= "1";
process.env.DB_PATH = join(tmpdir(), `uji-radar-${process.pid}.sqlite`);
const { parseFeed, urlBerita } = await import("./radar.ts");

test("feed berita: penerbit jadi sumber, item lama dibuang", () => {
  const xml = `<rss><channel>
    <item><title>Promo Gemini - Kompas</title><link>https://news.google.com/a</link><pubDate>Sat, 28 Nov 2026 01:00:00 GMT</pubDate><source url="https://kompas.com">Kompas</source></item>
    <item><title>Diskon AI</title><link>http://www.bing.com/news/apiclick.aspx?tid=1&amp;url=https%3a%2f%2fverge.com%2fb&amp;c=2</link><description>isi &amp; cuplikan</description><News:Source>The Verge</News:Source></item>
    <item><title>Lama</title><link>https://x.com/c</link><pubDate>Mon, 01 Jan 2024 00:00:00 GMT</pubDate></item>
  </channel></rss>`;
  const hasil = parseFeed(xml, "Google News", Date.parse("2026-11-27T00:00:00Z"));
  assert.deepEqual(hasil.map((h) => h.sumber), ["Kompas (Google News)", "The Verge (Google News)"]);
  assert.equal(hasil[1]?.cuplikan, "isi & cuplikan");
  assert.equal(hasil[1]?.url, "https://verge.com/b");
});

test("url berita", () => {
  assert.match(urlBerita("Google News", "promo Gemini", "id"), /q=promo%20Gemini%20when%3A1d&hl=id/);
  assert.match(urlBerita("Google News", "promo", "id", 7), /when%3A7d/);
  assert.equal(urlBerita("Bing News", "a b", "en"), "https://www.bing.com/news/search?q=a+b&format=rss");
});

test("saringan kata kunci sebelum AI", async () => {
  const { layakDinilai } = await import("./radar.ts");
  assert.ok(layakDinilai({ judul: "ChatGPT Plus gratis 1 bulan untuk mahasiswa", sumber: "Google News" }));
  assert.ok(layakDinilai({ judul: "Gemini Pro", sumber: "X", cuplikan: "diskon 50% sampai akhir bulan" }));
  assert.ok(layakDinilai({ judul: "Model gratis baru di OpenRouter: Foo", sumber: "OpenRouter" }));
  assert.ok(layakDinilai({ judul: "New Uncensored AI model released", sumber: "Google News" }));
  assert.ok(layakDinilai({ judul: "Top NSFW AI generators review", sumber: "Bing News" }));
  assert.equal(layakDinilai({ judul: "OpenAI umumkan pendanaan baru", sumber: "Google News" }), false);
});

test("berita kembar: satu per topik, topik yang sudah dikirim dilewati", async () => {
  const { satuPerTopik, kunciTopik } = await import("./radar.ts");
  assert.equal(kunciTopik(" Google AI Plus — Gratis Mahasiswa! "), "google-ai-plus-gratis-mahasiswa");
  assert.equal(kunciTopik(""), null);
  const rows = [
    { url: "a", topik: "gemini-plus-gratis-mahasiswa" },
    { url: "b", topik: "gemini-plus-gratis-mahasiswa" },
    { url: "c", topik: "gemini-pro-diskon" },
    { url: "d", topik: null },
    { url: "e", topik: "chatgpt-plus-diskon" },
  ];
  const h = satuPerTopik(rows, ["chatgpt-plus-diskon"]);
  assert.deepEqual(h.pakai.map((r) => r.url), ["a", "c", "d"]);
  assert.deepEqual(h.kembar.map((r) => r.url), ["b", "e"]);
});

test("Google News: hanya kueri indonesia, berhenti dan jeda sesudah 429", async (t) => {
  const { dariBerita } = await import("./radar.ts");
  const dipanggil: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    dipanggil.push(url);
    return new Response("", { status: 429 });
  });
  const c = { berita: { id: ["a", "b"], en: ["c"] }, jedaMs: 0 } as unknown as Parameters<typeof dariBerita>[0];
  assert.deepEqual(await dariBerita(c, 0, "Google News"), []);
  assert.equal(dipanggil.length, 1, "berhenti di 429 pertama");
  assert.match(dipanggil[0]!, /q=a%20when/);
  await dariBerita(c, 0, "Google News");
  assert.equal(dipanggil.length, 1, "masih dalam jeda");
  await dariBerita(c, 0, "Bing News");
  assert.equal(dipanggil.length, 2, "mesin lain tidak ikut terjeda");
});
