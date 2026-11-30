import assert from "node:assert/strict";
import { test } from "node:test";

process.env.TELEGRAM_TOKEN ??= "uji";
process.env.TELEGRAM_OWNER_CHAT_ID ??= "1";
process.env.DB_PATH = ":memory:";
const mod = await import("./loker.ts");
const { formatLoker, pisahKota, pisahPermintaan, susunDataAI } = mod;

test("permintaan AI dipisah dengan |", () => {
  assert.deepEqual(pisahPermintaan("magang web semarang | jelaskan syaratnya"), { kueri: "magang web semarang", permintaan: "jelaskan syaratnya" });
  assert.deepEqual(pisahPermintaan("data analyst"), { kueri: "data analyst", permintaan: "rangkum tiap lowongan" });
});

test("data untuk AI bernomor, deskripsi dipotong", () => {
  const teks = susunDataAI([
    { title: "Intern", public_slug: "a", description: "x".repeat(5000), enrichment: { requirements: [{ text: "Mahasiswa TI" }] } },
  ]);
  assert.match(teks, /^\[1\] Intern\n/);
  assert.match(teks, /- Mahasiswa TI/);
  assert.ok(teks.length < 1400);
});

test("kota dipisah dari kata kunci", () => {
  assert.deepEqual(pisahKota("magang frontend di semarang"), { q: "magang frontend", kota: "Semarang" });
  assert.deepEqual(pisahKota("intern jogja web"), { q: "intern web", kota: "Yogyakarta" });
  assert.deepEqual(pisahKota("data analyst"), { q: "data analyst" });
  assert.deepEqual(pisahKota("solo"), { q: "", kota: "Solo" });
});

test("format lowongan: gaji, deadline, link", () => {
  const teks = formatLoker(
    [
      {
        title: "Fullstack Developer Intern",
        company: "PT Contoh",
        location: "Semarang, Jawa Tengah, Indonesia",
        work_mode: "remote",
        apply_url: "https://freehire.me/api/v1/go/abc",
        public_slug: "abc",
        application_deadline: "2026-12-25",
        enrichment: { salary_min: 1_500_000, salary_max: 2_000_000, salary_currency: "IDR", salary_period: "month" },
      },
      { title: "Magang", public_slug: "xyz", enrichment: { salary_min: 1_000_000, salary_max: 1_040_000, salary_currency: "IDR" } },
    ],
    40,
    "magang",
  );
  assert.match(teks, /\(2 dari 40/);
  assert.match(teks, /Fullstack Developer Intern — PT Contoh/);
  assert.match(teks, /remote · Rp1,5 jt–2 jt\/bln · tutup 25 Des/);
  assert.match(teks, /https:\/\/freehire\.me\/jobs\/xyz/);
  assert.match(teks, /\n  Rp1 jt\n/);
});

test("format lowongan kosong", () => {
  assert.match(formatLoker([], 0, "astronot"), /Tidak ada lowongan "astronot"/);
});

test("/freelance memakai filter contract dan filter kota", async (t) => {
  const { handleText } = await import("./core.ts");
  const fetchTiruan = t.mock.method(globalThis, "fetch", async (url: string) => {
    const { searchParams } = new URL(url);
    assert.equal(searchParams.get("employment_type"), "contract");
    assert.equal(searchParams.get("cities"), "Yogyakarta");
    assert.equal(searchParams.get("q"), "frontend");
    return Response.json({ data: [], meta: { total: 0 } });
  });
  assert.match(await handleText("/freelance"), /Ketik kata kuncinya/);
  assert.match(await handleText("/freelance frontend jogja"), /Tidak ada lowongan freelance\/kontrak/);
  assert.equal(fetchTiruan.mock.callCount(), 1);
});

test("foto dengan permintaan review CV masuk AI loker dan hasilnya dicari di freehire", async (t) => {
  const { handlePesan } = await import("./core.ts");
  const { db } = await import("./db.ts");
  const key = process.env.AI_KEY_LOKER;
  process.env.AI_KEY_LOKER = "uji-loker";
  t.after(() => {
    if (key === undefined) delete process.env.AI_KEY_LOKER;
    else process.env.AI_KEY_LOKER = key;
  });
  let gagal = false;
  const fetchTiruan = t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    if (url.endsWith("/chat/completions")) {
      assert.equal(new Headers(init?.headers).get("authorization"), "Bearer uji-loker");
      const { messages } = JSON.parse(String(init?.body));
      assert.match(messages[1].content[1].image_url.url, /^data:image\/png;base64,/);
      return Response.json({ choices: [{ message: { content: JSON.stringify({
        review: "Jelaskan kontribusimu di proyek.", kueri: "frontend intern", skills: ["react"],
      }) } }] });
    }
    const { searchParams } = new URL(url);
    assert.equal(searchParams.get("q"), "frontend");
    assert.equal(searchParams.get("employment_type"), "internship");
    assert.equal(searchParams.get("skills"), "react");
    if (gagal) return new Response(null, { status: 503 });
    return Response.json({ data: [{ title: "Frontend Intern", public_slug: "frontend" }], meta: { total: 1 } });
  });
  const input = { teks: "Aku mau daftar magang frontend minggu depan. Ini CV versi terakhir, tolong review CV ini dari sisi pengalaman proyek ya.", foto: [Buffer.from("89504e470d0a1a0a", "hex")] };
  const balasan = (await handlePesan(input)).teks;
  assert.match(balasan, /Jelaskan kontribusimu/);
  assert.match(balasan, /Frontend Intern/);
  assert.match(balasan, /\/jobs\/frontend/);
  assert.equal(db.prepare("SELECT count(*) AS n FROM logbook_foto").get()?.n, 0);
  assert.equal(db.prepare("SELECT content FROM chat_history ORDER BY id DESC LIMIT 1").get()?.content, "[balasan review CV]");

  gagal = true;
  assert.match((await handlePesan(input)).teks, /Jelaskan kontribusimu[\s\S]+Freehire gagal/);
  assert.match((await handlePesan({ teks: "", dokumenCV: { jenis: "pdf", unduh: async () => Buffer.from("bukan PDF") } })).teks, /tidak terbaca sebagai PDF/);
  assert.equal(fetchTiruan.mock.callCount(), 4);
});

test("/loker tren memakai hitungan facet dan mengurutkan peringkat", async (t) => {
  const { handlePesan } = await import("./core.ts");
  const mock = t.mock.method(globalThis, "fetch", async (url: string) => {
    const { pathname, searchParams } = new URL(url);
    assert.equal(pathname, "/api/v1/jobs/facets");
    assert.equal(searchParams.get("countries"), "ID");
    assert.equal(searchParams.get("countries_only"), "true");
    assert.equal(searchParams.get("posted_within_days"), "14");
    return Response.json({ data: { total: 30, facets: {
      skills: { react: 3, javascript: 7 },
      category: { other: 20, software_engineering: 5 },
      cities: { Semarang: 2, Jakarta: 11 },
    } } });
  });
  const hasil = await handlePesan({ teks: "/loker tren" });
  assert.match(hasil.teks, /30 lowongan[\s\S]+javascript \(7\)[\s\S]+react \(3\)[\s\S]+software engineering \(5\)[\s\S]+Jakarta \(11\)[\s\S]+Semarang \(2\)/);
  assert.doesNotMatch(hasil.teks, /other/);
  if (hasil.gambar) assert.equal(Buffer.from(hasil.gambar).subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(mock.mock.callCount(), 1);
});

test("pantau: tambah, daftar, lepas", () => {
  const { ubahPantau, daftarPantau } = mod;
  assert.match(ubahPantau("pantau", "magang web semarang"), /Dipantau/);
  assert.match(ubahPantau("pantau", "magang web semarang"), /sudah dipantau/);
  assert.match(ubahPantau("pantau", ""), /1\. magang web semarang/);
  assert.match(ubahPantau("lepas", "1"), /Berhenti memantau "magang web semarang"/);
  assert.deepEqual(daftarPantau(), []);
});

test("putaran pantau: lowongan yang sama tidak dikirim dua kali", async () => {
  const { ubahPantau, putaranLoker } = mod;
  const { setPengirim } = await import("./kirim.ts");
  const terkirim: string[] = [];
  setPengirim(async (t) => void terkirim.push(t));
  const asli = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (u: string) => {
    urls.push(String(u));
    // AI_KEY_LOKER tidak diisi, jadi hanya freehire yang dipanggil; rangkuman jatuh ke daftar mentah.
    return new Response(JSON.stringify({ data: [{ title: "Intern Web", public_slug: "intern-web-1" }], meta: { total: 1 } }));
  }) as typeof fetch;
  try {
    ubahPantau("pantau", "intern web jogja");
    assert.match(await putaranLoker(), /1 pesan dikirim/);
    assert.match(await putaranLoker(), /0 pesan dikirim/);
  } finally {
    globalThis.fetch = asli;
  }
  assert.equal(terkirim.length, 1);
  assert.match(terkirim[0] ?? "", /^💼 Loker baru — "intern web jogja" \(1\)/);
  assert.match(urls[0] ?? "", /posted_within_days=3/);
  assert.match(urls[0] ?? "", /cities=Yogyakarta/);
});
