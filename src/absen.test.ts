import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.TELEGRAM_TOKEN ??= "uji";
process.env.TELEGRAM_OWNER_CHAT_ID ??= "1";
process.env.DB_PATH = join(tmpdir(), `uji-absen-${process.pid}.sqlite`);
process.env.SIADIN_NIM = "A11.2024.00000";
process.env.SIADIN_PASSWORD = "rahasia-uji";
const { absen, cekSesi, parseSesi, periodeAbsen, siap, teksAbsen, tombolAbsen } = await import("./absen.ts");
const { setPengirim } = await import("./kirim.ts");

const item = (o: Record<string, unknown> = {}) => ({
  id_master: 77, nmmk: "Pemrograman Web", klpk: "A11.4501", kdds: "H11", jam_mulai: "08:00:00", jam_selesai: "09:40:00",
  prsn_hadir: 82.4, jam_kul: 1, is_attend: 0, ...o,
});

test("sesi: tombol hanya kalau dosen sudah membuka dan belum absen", () => {
  assert.equal(parseSesi("online", item())?.dibuka, true);
  assert.equal(parseSesi("online", item({ jam_kul: 0 }))?.dibuka, false);
  assert.equal(parseSesi("online", item({ jam_kul: "0" }))?.dibuka, false);
  const hadir = parseSesi("online", item({ is_attend: 1 }));
  assert.deepEqual([hadir?.dibuka, hadir?.hadir], [false, true]);
  // Format tak dikenal tidak boleh memunculkan tombol absen.
  assert.equal(parseSesi("online", item({ jam_kul: undefined }))?.dibuka, false);
  assert.equal(parseSesi("online", item({ is_attend: null }))?.dibuka, false);
  assert.equal(parseSesi("online", item({ id_master: undefined })), undefined);
  assert.equal(parseSesi("online", "bukan objek"), undefined);
  assert.deepEqual([parseSesi("online", item())?.mulai, parseSesi("online", item({ jam_mulai: "2026-12-07 13.30" }))?.mulai], [480, 810]);
});

test("teks daftar: matkul, persen kehadiran, dan status", () => {
  const teks = teksAbsen([parseSesi("online", item()), parseSesi("matr", item({ id_master: 2, nmmk: "Basis Data", jam_kul: 0, prsn_hadir: 0 }))].flatMap((s) => s ?? []));
  assert.match(teks, /Pemrograman Web \(A11\.4501\) 08\.00–09\.40\n {2}kehadiran 82% · 🟢 absen dibuka/);
  assert.match(teks, /Basis Data.*\n {2}kehadiran 0% · ⏳ belum dibuka dosen/);
  assert.equal(teksAbsen([]), "Belum ada presensi hari ini.");
});

test("jendela polling: Senin-Sabtu 07.00-19.00 WIB, ganti kunci tiap 2 menit", () => {
  const wib = (tgl: string, jam: string) => Date.parse(`${tgl}T${jam}:00+07:00`);
  assert.equal(periodeAbsen(wib("2026-12-07", "06:59")), undefined);
  assert.equal(periodeAbsen(wib("2026-12-07", "19:00")), undefined);
  assert.equal(periodeAbsen(wib("2026-12-06", "10:00")), undefined, "Minggu");
  assert.ok(periodeAbsen(wib("2026-12-12", "10:00")), "Sabtu");
  const a = periodeAbsen(wib("2026-12-07", "08:00"));
  assert.equal(a, periodeAbsen(wib("2026-12-07", "08:01")));
  assert.notEqual(a, periodeAbsen(wib("2026-12-07", "08:02")));
});

type Panggilan = { url: string; method: string; auth: string | null; body?: unknown };

// Server SiAdin tiruan: `sesi` dipakai ketiga endpoint daftar, POST absen mengubah is_attend jadi 1.
function tiruSiadin(awal: Record<string, unknown>[], opsi: { login?: number } = {}) {
  const panggilan: Panggilan[] = [];
  let sesi = awal;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    const catatan: Panggilan = { url: String(url).replace("https://api.dinus.ac.id/api/v1/siadin/", ""), method: init?.method ?? "GET", auth: headers.get("authorization") };
    if (typeof init?.body === "string") catatan.body = JSON.parse(init.body);
    panggilan.push(catatan);
    const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
    if (catatan.url === "login") return opsi.login ? json({ message: "salah" }, opsi.login) : json({ data: { access_token: "token-uji", refresh_token: "r" } });
    if (catatan.auth !== "Bearer token-uji") return json({}, 401);
    if (catatan.method === "POST") {
      sesi = sesi.map((s) => (s.id_master === (catatan.body as { id_master: unknown }).id_master ? { ...s, is_attend: 1 } : s));
      return json({ code: 200 });
    }
    return json({ code: 200, data: { is_show: 1, jadwal: catatan.url === "get-krs-online" ? sesi : [] } });
  }) as typeof fetch;
  return { panggilan, posts: () => panggilan.filter((p) => p.method === "POST" && p.url !== "login") };
}

test("absen: POST memakai id_master dan kdds dari server, bukan dari tombol", async () => {
  const s = tiruSiadin([item()]);
  assert.match(await absen("online", "77"), /✅ Absen Pemrograman Web tercatat\. Kehadiran 82%/);
  assert.deepEqual(s.posts().map((p) => [p.url, p.auth, p.body]), [["absensi-online", "Bearer token-uji", { comment: "", id_master: 77, kdds: "H11" }]]);
  assert.equal(s.panggilan.filter((p) => p.url === "login").length, 1, "token dipakai ulang");
});

test("absen: tombol basi tidak menembak POST", async () => {
  let s = tiruSiadin([item({ jam_kul: 0 })]);
  assert.match(await absen("online", "77"), /belum dibuka dosen/);
  s = tiruSiadin([item({ is_attend: 1 })]);
  assert.match(await absen("online", "77"), /sudah tercatat hadir/);
  s = tiruSiadin([]);
  assert.match(await absen("online", "77"), /tidak ada/);
  assert.equal(s.posts().length, 0);
});

test("tombol Telegram: hanya data absen yang valid yang diproses", async () => {
  const s = tiruSiadin([item()]);
  assert.equal(await tombolAbsen("lain:online:77"), undefined);
  assert.equal(await tombolAbsen("absen:online:77;DROP"), undefined);
  assert.equal(await tombolAbsen("absen:xyz:77"), undefined);
  assert.equal(s.panggilan.length, 0);
  assert.match((await tombolAbsen("absen:online:77")) ?? "", /tercatat/);
});

test("cek berkala: satu pemberitahuan per sesi dibuka, pengingat sekali, galat tidak membanjiri", async () => {
  const pesan: { teks: string; tombol?: { data: string }[] }[] = [];
  setPengirim(async (teks, tombol) => void pesan.push({ teks, tombol }));
  const wib = (jam: string) => Date.parse(`2026-12-08T${jam}:00+07:00`);

  tiruSiadin([item({ id_master: 5, jam_kul: 0 })]);
  await cekSesi(wib("08:10"));
  assert.equal(pesan.length, 0, "belum 15 menit");
  await cekSesi(wib("08:16"));
  await cekSesi(wib("08:18"));
  assert.equal(pesan.length, 1);
  assert.match(pesan[0]?.teks ?? "", /sudah mulai 16 menit.*belum dibuka/);

  tiruSiadin([item({ id_master: 5 })]);
  await cekSesi(wib("08:20"));
  await cekSesi(wib("08:20"));
  assert.equal(pesan.length, 2);
  assert.match(pesan[1]?.teks ?? "", /Absen Pemrograman Web sudah dibuka/);
  assert.deepEqual(pesan[1]?.tombol?.map((t) => t.data), ["absen:online:5"]);

  // Token lama ditolak (401), lalu login ulang ditolak (400): satu laporan galat dalam 3 jam.
  globalThis.fetch = (async (url: string) => new Response("{}", { status: String(url).endsWith("login") ? 400 : 401 })) as typeof fetch;
  await cekSesi(wib("09:00"));
  await cekSesi(wib("09:02"));
  assert.equal(pesan.length, 3);
  assert.match(pesan[2]?.teks ?? "", /login SiAdin ditolak/);
  assert.equal(siap(), true);
});

test("absen otomatis: 1 menit setelah dibuka, sekali per sesi, bisa dimatikan", async (t) => {
  const { perintahAbsen } = await import("./absen.ts");
  const pesan: { teks: string; tombol?: { data: string }[] }[] = [];
  setPengirim(async (teks, tombol) => void pesan.push({ teks, tombol }));
  const wib = (jam: string) => Date.parse(`2026-12-09T${jam}:00+07:00`);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const tunggu = async (n = 20) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

  // Timer: absen terlihat dibuka 09.30, belum ditekan, 1 menit kemudian bot absen sendiri.
  let s = tiruSiadin([item({ id_master: 9 })]);
  await cekSesi(wib("09:30"));
  assert.equal(s.posts().length, 0);
  assert.match(pesan.at(-1)?.teks ?? "", /sudah dibuka.*Kalau 1 menit belum kamu tekan, bot absen otomatis/s);
  t.mock.timers.tick(60_000);
  await tunggu();
  await cekSesi(wib("09:32"));
  assert.deepEqual(s.posts().map((p) => p.body), [{ comment: "", id_master: 9, kdds: "H11" }], "satu POST saja");
  assert.match(pesan.at(-1)?.teks ?? "", /^🤖 Absen otomatis: ✅ Absen Pemrograman Web tercatat/);
  assert.equal(pesan.at(-1)?.tombol, undefined);

  // Ditekan sendiri sebelum 1 menit: timer tidak menembak POST kedua.
  s = tiruSiadin([item({ id_master: 13 })]);
  await cekSesi(wib("09:30"));
  await tombolAbsen("absen:online:13");
  t.mock.timers.tick(60_000);
  await tunggu();
  assert.equal(s.posts().length, 1);

  // Cadangan polling (timer hilang karena bot restart): polling berikutnya yang absen.
  s = tiruSiadin([item({ id_master: 14 })]);
  await cekSesi(wib("10:00"));
  t.mock.timers.reset();
  await cekSesi(wib("10:02"));
  assert.equal(s.posts().length, 1);
  t.mock.timers.enable({ apis: ["setTimeout"] });

  // Saklar mati: bot hanya memberi tahu, tidak absen sendiri.
  assert.match((await perintahAbsen("/absen otomatis mati"))?.teks ?? "", /MATI/);
  s = tiruSiadin([item({ id_master: 11 })]);
  await cekSesi(wib("09:37"));
  t.mock.timers.tick(60_000);
  await tunggu();
  await cekSesi(wib("09:39"));
  assert.equal(s.posts().length, 0);
  assert.doesNotMatch(pesan.at(-1)?.teks ?? "", /otomatis/);
  assert.match((await perintahAbsen("/absen otomatis hidup"))?.teks ?? "", /HIDUP/);
});
