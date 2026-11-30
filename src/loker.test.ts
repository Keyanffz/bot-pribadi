import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.TELEGRAM_TOKEN ??= "uji";
process.env.TELEGRAM_OWNER_CHAT_ID ??= "1";
process.env.DB_PATH = join(tmpdir(), `uji-loker-${process.pid}.sqlite`);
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
