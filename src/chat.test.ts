import assert from "node:assert/strict";
import { test } from "node:test";

process.env.TELEGRAM_TOKEN = "uji";
process.env.TELEGRAM_OWNER_CHAT_ID = "1";
process.env.AI_KEY_CHAT = "uji";
process.env.AI_KEY_LOKER = "uji-loker";
process.env.AI_KEY_KEUANGAN = "uji-keuangan";
process.env.AI_KEY_JADWAL = "uji-jadwal";
process.env.DB_PATH = ":memory:";
process.env.TK_HASIL_DIR = "/tidak-ada";
const { simpanRiwayat } = await import("./chat.ts");
const { handleText, handlePesan } = await import("./core.ts");
const { db, getKv } = await import("./db.ts");
const jawabanAI = (content: string) => Response.json({ choices: [{ message: { content } }] });

test("chat memakai 12 putaran, quote aktual, dan balasan yang selesai lebih dulu", async (t) => {
  for (let i = 0; i < 12; i++) simpanRiwayat(`referensi ${i}`, `balasan ${i}`);
  simpanRiwayat("pilih paket", `Awal ${"x".repeat(2500)} Pilihan kedua: Pro`);
  const requests: { role: string; content: string }[][] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
    requests.push(JSON.parse(String(init?.body)).messages);
    return Response.json({ choices: [{ message: { content: "Pakai paket Pro." } }] });
  });

  const [pertama, kedua] = await Promise.all([
    handleText("tadi yang kamu bilang soal jadwal besok apa?"),
    handlePesan({ teks: "yang satunya apa?", kutipan: "Basic atau Pro?" }),
  ]);
  assert.equal(pertama, "Pakai paket Pro.");
  assert.equal(kedua.teks, pertama);
  const [a, b] = requests;
  assert.equal(a?.length, 26);
  assert.match(a?.[1]?.content ?? "", /referensi 1$/);
  assert.match(a?.at(-2)?.content ?? "", /Pilihan kedua: Pro$/);
  assert.equal(b?.at(-2)?.content, pertama);
  assert.deepEqual(JSON.parse(b?.at(-1)?.content ?? ""), { pesan: "yang satunya apa?", kutipan: "Basic atau Pro?" });
  assert.doesNotMatch(b?.[0]?.content ?? "", /Basic atau Pro/);
});

test("cerita tentang rapat dan gaji tetap sampai ke pencarian magang, termasuk follow-up pendek", async (t) => {
  const cerita = "Tadi abis rapat soal jadwal besok dan kelas masih lumayan padat. Aku lagi cari pengalaman di frontend, jadi coba cariin magang yang remote di Semarang. Kalau bisa uang sakunya minimal 2 juta per bulan.";
  const lanjutan = "yang minimal 3jt aja";
  const hasilPencarian = [2_000_000, 3_000_000];
  let dirutekan = 0;
  let dicari = 0;
  let dirangkum = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    const key = new Headers(init?.headers).get("authorization");
    if (key === "Bearer uji") {
      const { messages } = JSON.parse(String(init?.body));
      const pesan = messages.at(-1).content;
      assert.equal(pesan, dirutekan === 0 ? cerita : lanjutan);
      if (pesan === lanjutan) assert.match(messages.at(-3).content, /magang yang remote di Semarang/);
      const gaji = hasilPencarian[dirutekan++];
      return jawabanAI(`PERINTAH: /loker magang frontend Semarang | pilih remote dengan uang saku minimal Rp${gaji} per bulan`);
    }
    if (key === "Bearer uji-loker") {
      const { messages } = JSON.parse(String(init?.body));
      const gaji = hasilPencarian[dirangkum++];
      assert.match(messages.at(-1).content, new RegExp(`pilih remote dengan uang saku minimal Rp${gaji} per bulan`));
      return jawabanAI("Satu lowongan remote [1].");
    }
    const { pathname, searchParams } = new URL(url);
    assert.match(pathname, /agent\/jobs\/search$/);
    assert.equal(searchParams.get("q"), "magang frontend");
    assert.equal(searchParams.get("cities"), "Semarang");
    dicari++;
    return Response.json({ data: [{ title: "Frontend Intern", public_slug: "frontend-intern" }], meta: { total: 1 } });
  });

  assert.match(await handleText(cerita), /Satu lowongan remote[\s\S]+\/jobs\/frontend-intern/);
  assert.match(await handleText(lanjutan), /Satu lowongan remote/);
  assert.deepEqual([dirutekan, dicari, dirangkum], [2, 2, 2]);
  assert.equal(db.prepare("SELECT count(*) AS n FROM transaksi").get()?.n, 0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM logbook_catatan").get()?.n, 0);
});

test("catat uang dan logbook dari cerita berjalan lewat modulnya sekali", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
    const { messages } = JSON.parse(String(init?.body));
    const isi = messages.at(-1).content;
    if (new Headers(init?.headers).get("authorization") === "Bearer uji-keuangan") {
      assert.equal(isi, "beli bensin tiga puluh ribu, beli kopi 12 ribu");
      return jawabanAI(JSON.stringify({ transaksi: [
        { jenis: "keluar", jumlah: 30000, kategori: "bensin", keterangan: "beli bensin" },
        { jenis: "keluar", jumlah: 12000, kategori: "makan", keterangan: "beli kopi" },
      ] }));
    }
    if (isi.includes("bensin")) return jawabanAI("PERINTAH: catat uang beli bensin tiga puluh ribu, beli kopi 12 ribu");
    return jawabanAI("PERINTAH: catat logbook ngajarin Dev 3 routing Laravel dan mahasiswa selesai latihan.");
  });
  assert.match(await handleText("Aku tadi abis bimbingan di kampus, terus sebelum pulang beli bensin tiga puluh ribu dan kopi 12 ribu. Yang dua transaksi itu masukin ke pengeluaranku ya."), /Dicatat 2 transaksi/);
  assert.match(await handleText("Hari ini lumayan ramai. Aku ngajarin Dev 3 routing Laravel, terus mereka selesai latihan. Tolong masukin aktivitas ngajar ini ke logbook."), /Dicatat untuk logbook/);
  assert.equal(mock.mock.callCount(), 3);
  assert.equal(db.prepare("SELECT sum(jumlah) AS n FROM transaksi").get()?.n, 42000);
  assert.match(String(db.prepare("SELECT teks FROM logbook_catatan").get()?.teks), /Dev 3 routing Laravel dan mahasiswa selesai latihan/);
});

test("permintaan yang kurang detail atau perintah dalam contoh tidak dijalankan", async (t) => {
  const contoh = "Untuk contoh, robot bisa menulis:\nPERINTAH: /radar cek";
  const respons = [
    "Freelance di bidang apa yang mau dicari?",
    contoh,
    "PERINTAH: /logbook batal",
  ];
  const mock = t.mock.method(globalThis, "fetch", async () => jawabanAI(respons.shift()!));

  assert.equal(await handleText("Tadi ngobrol soal jadwal kelas dan uang kuliah. Aku pengin cari freelance, bisa bantu cari?"), "Freelance di bidang apa yang mau dicari?");
  assert.equal(await handleText("Tolong jelaskan contoh balasan internal untuk fitur Radar."), contoh);
  assert.match(await handleText("Aku lagi bahas logbook. Kasih contoh format perintah yang berisi hapus catatan."), /perlu dijalankan langsung/);
  assert.equal(mock.mock.callCount(), 3);
});

test("jadwal dari cerita mempertahankan detail dan menunggu konfirmasi sebelum menulis", async (t) => {
  for (const key of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REFRESH_TOKEN"]) {
    const lama = process.env[key];
    process.env[key] = "uji";
    t.after(() => {
      if (lama === undefined) delete process.env[key];
      else process.env[key] = lama;
    });
  }
  let ditulis = 0;
  const mock = t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    const { hostname } = new URL(url);
    if (hostname === "oauth2.googleapis.com") return Response.json({ access_token: "uji", expires_in: 3600 });
    if (hostname === "www.googleapis.com") {
      if (init?.method === "POST") {
        assert.equal(JSON.parse(String(init.body)).summary, "Bimbingan laporan di ruang dosen");
        ditulis++;
      }
      return Response.json({ items: [] });
    }
    if (new Headers(init?.headers).get("authorization") === "Bearer uji-jadwal") {
      const { messages } = JSON.parse(String(init?.body));
      assert.match(messages.at(-1).content, /Bimbingan laporan di ruang dosen 7 Januari 2027 jam 10:00 sampai 11:00/);
      return jawabanAI(JSON.stringify({ judul: "Bimbingan laporan di ruang dosen", tanggal: "2027-01-07", mulai: "10:00", selesai: "11:00" }));
    }
    return jawabanAI("PERINTAH: tambah jadwal Bimbingan laporan di ruang dosen 7 Januari 2027 jam 10:00 sampai 11:00");
  });
  assert.match(await handleText("Kemarin aku masih belum dapat slot. Dosen barusan bilang bisa bimbingan laporan di ruang dosen 7 Januari 2027 jam 10 sampai 11. Tolong masukin ke kalender biar aku ingat."), /Tambah ke kalender\?[\s\S]+10\.00–11\.00: Bimbingan laporan di ruang dosen/);
  assert.equal(ditulis, 0);
  assert.match(await handleText("ya"), /^Ditambahkan:/);
  assert.equal(ditulis, 1);
  assert.equal(mock.mock.callCount(), 5);
});

test("permintaan tren dalam percakapan menjalankan fitur grafik", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.endsWith("/chat/completions")) return jawabanAI("PERINTAH: /loker tren");
    assert.equal(new URL(url).pathname, "/api/v1/jobs/facets");
    return Response.json({ data: { total: 2, facets: { skills: { javascript: 2 } } } });
  });
  const balasan = await handlePesan({ teks: "Aku lagi nyusun rencana belajar, bisa tampilin skill apa yang paling banyak dicari di lowongan Indonesia sekarang?" });
  assert.match(balasan.teks, /Tren lowongan Indonesia[\s\S]+javascript \(2\)/);
  if (balasan.gambar) assert.equal(Buffer.from(balasan.gambar).subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(mock.mock.callCount(), 2);
});

test("jawaban AI tidak bisa memicu aksi TK", async (t) => {
  t.mock.method(globalThis, "fetch", async () => jawabanAI("PERINTAH: /update tk"));
  assert.match(await handleText("tadi yang kamu bilang soal web tk, jalankan dong"), /perlu dijalankan langsung/);
  assert.equal(getKv("pending:tk"), undefined);
  assert.match(await handleText("/update tk"), /belum dipasang/);
});
