import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { completeJson, complete } from "./ai.ts";
import { config, NAMA_PEMILIK } from "./config.ts";
import { db, getKv, setKv } from "./db.ts";
import { google, googleSiap } from "./google.ts";
import type { Jejak } from "./jejak-kumpul.ts";
import { kirimPemilik } from "./kirim.ts";
import { catatanLogbook } from "./niat.ts";
import { ambil, daftarKonfirmasi, tunggu } from "./konfirmasi.ts";
import { daftarTugas } from "./penjadwal.ts";
import { daftarRute, kirimJson, tokenCocok } from "./server.ts";
import { sambil } from "./status.ts";
import { awalHari, geserHari, hariKe, labelTanggal, menitWIB, tanggalPanjang, tanggalWIB } from "./waktu.ts";

const DRAFT_BERLAKU_MS = 48 * 3600_000;
const KOLOM_TANGGAL = /tanggal|tgl|date/i;
const KOLOM_BUKTI = /bukti|dokumentasi|lampiran|tautan|link/i;
// Kolom Minggu biasanya di-merge per minggu dan sudah diisi sendiri, jadi tidak disusun AI.
const KOLOM_MINGGU = /^minggu\b/i;
const kolomDisusun = (k: string) => !KOLOM_TANGGAL.test(k) && !KOLOM_BUKTI.test(k) && !KOLOM_MINGGU.test(k);
const KOREKSI = /^(tambahin|tambahkan|tambah|ubah|ganti|hapus|koreksi|revisi|perbaiki)\s*:\s*(.+)$/is;
const GAYA =
  "Gaya: kalimat pendek, bahasa Indonesia baku, tanpa melebih-lebihkan, jangan mengarang hal yang tidak ada di bahan. Bagian yang tidak diketahui tulis [ISI: keterangan singkat].";

type Draft = Record<string, string>;
type JejakDenganSumber = Jejak & { sumber?: string };

const q = {
  tambahCatatan: db.prepare("INSERT INTO logbook_catatan (tanggal, teks) VALUES (?, ?)"),
  catatan: db.prepare("SELECT id, teks FROM logbook_catatan WHERE tanggal = ? ORDER BY id"),
  hapusCatatanTerakhir: db.prepare(
    "DELETE FROM logbook_catatan WHERE id = (SELECT id FROM logbook_catatan WHERE tanggal = ? ORDER BY id DESC LIMIT 1) RETURNING teks",
  ),
  tambahFoto: db.prepare("INSERT INTO logbook_foto (tanggal, path, keterangan) VALUES (?, ?, ?)"),
  foto: db.prepare("SELECT id, path, keterangan, drive_link FROM logbook_foto WHERE tanggal = ? ORDER BY id"),
  setLinkFoto: db.prepare("UPDATE logbook_foto SET drive_link = ? WHERE id = ?"),
  simpanJejak: db.prepare(`
    INSERT INTO logbook_jejak (tanggal, sumber, data) VALUES (?, ?, ?)
    ON CONFLICT (tanggal) DO UPDATE SET sumber = excluded.sumber, data = excluded.data, diterima_at = datetime('now')
  `),
  jejak: db.prepare("SELECT sumber, data FROM logbook_jejak WHERE tanggal = ?"),
  simpanDraft: db.prepare(`
    INSERT INTO logbook_draft (tanggal, isi, status) VALUES (?, ?, ?)
    ON CONFLICT (tanggal) DO UPDATE SET isi = excluded.isi, status = excluded.status, updated_at = datetime('now')
  `),
  draft: db.prepare("SELECT isi, status FROM logbook_draft WHERE tanggal = ?"),
  draftTerakhir: db.prepare("SELECT tanggal FROM logbook_draft WHERE status = 'draft' ORDER BY tanggal DESC LIMIT 1"),
  draftRentang: db.prepare("SELECT tanggal, isi FROM logbook_draft WHERE tanggal >= ? AND tanggal < ? ORDER BY tanggal"),
};

function teksCatatan(tanggal: string): string[] {
  return q.catatan.all(tanggal).map((r) => String(r.teks));
}

function bacaJejak(tanggal: string): JejakDenganSumber | undefined {
  const r = q.jejak.get(tanggal);
  return r ? (JSON.parse(String(r.data)) as JejakDenganSumber) : undefined;
}

// Untuk konteks chat AI: catatan hari ini dan sejauh mana sudah ditulis ke Sheet.
export function ringkasLogbook(tanggal: string): string {
  const catatan = teksCatatan(tanggal);
  const status = bacaDraft(tanggal)?.status;
  const tahap = status === "ditulis" ? "sudah ditulis ke Google Sheet" : status === "draft" ? `draft sudah disusun, menunggu ${NAMA_PEMILIK} balas oke` : "belum ditulis ke Sheet";
  return [
    `Logbook hari ini: ${catatan.length} catatan, ${q.foto.all(tanggal).length} foto; ${tahap}.`,
    ...catatan.map((c) => `- ${c}`),
  ].join("\n");
}

function bacaDraft(tanggal: string): { isi: Draft; status: string } | undefined {
  const r = q.draft.get(tanggal);
  return r ? { isi: JSON.parse(String(r.isi)) as Draft, status: String(r.status) } : undefined;
}

function sheetId(): string {
  const id = process.env.LOGBOOK_SHEET_ID;
  if (!id) throw new Error("LOGBOOK_SHEET_ID belum diisi");
  return id;
}

function namaRentang(sel: string): string {
  const tab = process.env.LOGBOOK_SHEET_TAB;
  return tab ? `'${tab.replace(/'/g, "''")}'!${sel}` : sel;
}

const rentang = (sel: string) => encodeURIComponent(namaRentang(sel));

async function bacaHeader(): Promise<string[]> {
  const data = await google<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${sheetId()}/values/${rentang("1:1")}`,
  );
  const header = (data.values?.[0] ?? []).map((h) => h.trim()).filter(Boolean);
  if (header.length === 0) throw new Error("baris judul sheet logbook kosong");
  return header;
}

async function bacaIsiSheet(): Promise<string[][]> {
  const data = await google<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${sheetId()}/values/${rentang("A1:Z")}`,
  );
  return data.values ?? [];
}

// kolom dan baris mulai dari 0, jadi kolom 2 baris 55 = C56.
const sel = (kolom: number, baris: number) => namaRentang(`${String.fromCharCode(65 + kolom)}${baris + 1}`);

async function ubahSel(data: { range: string; values: string[][] }[]): Promise<void> {
  await google(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId()}/values:batchUpdate`, {
    method: "POST",
    json: { valueInputOption: "USER_ENTERED", data },
  });
}

// Sheet yang barisnya sudah disiapkan per tanggal ("Jumat, 27 November 2026" atau "2026-11-27").
// awalMinggu = baris pertama minggu itu, tempat isi sel Minggu/Dokumentasi yang di-merge per minggu.
export function cariBaris(isi: string[][], tanggal: string): { baris: number; awalMinggu: number } | undefined {
  const header = isi[0] ?? [];
  const kTanggal = header.findIndex((h) => KOLOM_TANGGAL.test(h));
  if (kTanggal < 0) return undefined;
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, "");
  const panjang = tanggalPanjang(tanggal);
  const dicari = new Set([norm(panjang), norm(panjang.replace(/^\S+,\s*/, "")), norm(tanggal)]);
  const baris = isi.findIndex((r, i) => i > 0 && dicari.has(norm(r[kTanggal] ?? "")));
  if (baris < 0) return undefined;
  const kMinggu = header.findIndex((h) => KOLOM_MINGGU.test(h));
  let awalMinggu = baris;
  while (kMinggu >= 0 && awalMinggu > 1 && !(isi[awalMinggu]?.[kMinggu] ?? "").trim()) awalMinggu--;
  return { baris, awalMinggu };
}

async function tambahBaris(nilai: string[]): Promise<void> {
  await google(
    `https://sheets.googleapis.com/v4/spreadsheets/${sheetId()}/values/${rentang("A1")}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    { method: "POST", json: { values: [nilai] } },
  );
}

async function folderDrive(nama: string, kunci: string, induk?: string): Promise<string> {
  const ada = getKv(kunci);
  if (ada) return ada;
  const f = await google<{ id: string }>("https://www.googleapis.com/drive/v3/files", {
    method: "POST",
    json: { name: nama, mimeType: "application/vnd.google-apps.folder", ...(induk ? { parents: [induk] } : {}) },
  });
  setKv(kunci, f.id);
  return f.id;
}

// Logbook MBKM / Minggu ke-N. Tanpa LOGBOOK_MULAI nomor minggu tidak diketahui, jadi foto masuk folder induk.
async function folderFoto(tanggal: string): Promise<string> {
  const induk = await folderDrive("Logbook MBKM", "logbook_drive_folder");
  const n = mingguKe(tanggal);
  return /^\d+$/.test(n) ? folderDrive(`Minggu ke-${n}`, `logbook_drive_minggu_${n}`, induk) : induk;
}

// "Dokumentasi Jumat 27 Nov - Rapat sama dosen bahas progres (2).jpg"
export function namaFoto(tanggal: string, ke: number, topik: string): string {
  const bersih = topik
    .replace(/^\(foto\)\s*/, "")
    .replace(/^(tadi|td|tdi|barusan|abis|habis)\s+/i, "")
    .replace(/[\\/:*?"<>|\s]+/g, " ")
    .trim();
  const pendek = bersih.length > 60 ? bersih.slice(0, 60).replace(/\s+\S*$/, "") : bersih;
  const judul = pendek ? ` - ${pendek[0]!.toUpperCase()}${pendek.slice(1)}` : "";
  return `Dokumentasi ${labelTanggal(tanggal)}${judul}${ke > 1 ? ` (${ke})` : ""}.jpg`;
}

// Foto tanpa keterangan memakai catatan teks terakhir hari itu sebagai topik.
function topikFoto(tanggal: string, keterangan: string): string {
  return keterangan.trim() || teksCatatan(tanggal).filter((t) => !t.startsWith("(foto)")).at(-1) || "";
}

async function unggahFoto(path: string, nama: string, tanggal: string): Promise<string> {
  const batas = `batas${Date.now()}`;
  const meta = JSON.stringify({ name: nama, parents: [await folderFoto(tanggal)] });
  const body = Buffer.concat([
    Buffer.from(`--${batas}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n`),
    Buffer.from(`--${batas}\r\nContent-Type: image/jpeg\r\n\r\n`),
    readFileSync(path),
    Buffer.from(`\r\n--${batas}--`),
  ]);
  const f = await google<{ webViewLink?: string; id: string }>(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink",
    { method: "POST", body, contentType: `multipart/related; boundary=${batas}` },
  );
  return f.webViewLink ?? `https://drive.google.com/file/d/${f.id}/view`;
}

function validasiJejak(data: unknown): Jejak | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const d = data as Record<string, unknown>;
  if (typeof d.tanggal !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d.tanggal)) return undefined;
  const daftar = <T>(v: unknown, f: (x: Record<string, unknown>) => T | undefined): T[] =>
    (Array.isArray(v) ? v : [])
      .slice(0, 200)
      .flatMap((x) => (typeof x === "object" && x !== null ? [f(x as Record<string, unknown>)] : []))
      .filter((x): x is T => x !== undefined);
  const s = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
  return {
    tanggal: d.tanggal,
    commit: daftar(d.commit, (c) => ({
      repo: s(c.repo, 80),
      pesan: s(c.pesan, 200),
      link: typeof c.link === "string" && c.link.startsWith("https://github.com/") ? c.link.slice(0, 300) : undefined,
    })),
    log: daftar(d.log, (l) => ({ proyek: s(l.proyek, 80), isi: s(l.isi, 2000) })),
    sesi: daftar(d.sesi, (x) => ({ folder: s(x.folder, 80), judul: s(x.judul, 150) })),
    tk: d.tk === true,
  };
}

async function commitGithub(tanggal: string): Promise<Jejak["commit"]> {
  const token = process.env.GITHUB_TOKEN;
  const user = process.env.GITHUB_USER;
  if (!token || !user) return [];
  const qs = `author:${user} author-date:${tanggal}T00:00:00+07:00..${tanggal}T23:59:59+07:00`;
  const res = await fetch(`https://api.github.com/search/commits?q=${encodeURIComponent(qs)}&per_page=100`, {
    headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}`, "user-agent": "bot-pribadi" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  const data = (await res.json()) as {
    items?: { html_url: string; commit: { message: string }; repository: { name: string } }[];
  };
  return (data.items ?? []).map((i) => ({
    repo: i.repository.name,
    pesan: i.commit.message.split("\n")[0] ?? "",
    link: i.html_url,
  }));
}

function bahanTeks(tanggal: string, jejak: Jejak | undefined): string {
  const catatan = teksCatatan(tanggal);
  const foto = q.foto.all(tanggal).map((f) => String(f.keterangan));
  const baris = [`Tanggal: ${labelTanggal(tanggal)} (${tanggal})`];
  baris.push("Catatan chat:", ...(catatan.length ? catatan.map((c) => `- ${c}`) : ["- (tidak ada)"]));
  if (jejak) {
    baris.push("Commit:", ...(jejak.commit.length ? jejak.commit.map((c) => `- ${c.repo}: ${c.pesan}`) : ["- (tidak ada)"]));
    baris.push("Log proyek:", ...(jejak.log.length ? jejak.log.map((l) => `- ${l.proyek}: ${l.isi}`) : ["- (tidak ada)"]));
    baris.push("Sesi kerja:", ...(jejak.sesi.length ? jejak.sesi.map((x) => `- ${x.folder}: ${x.judul}`) : ["- (tidak ada)"]));
    if (jejak.tk) baris.push("- kerja di proyek TK (tanpa detail)");
  }
  baris.push(`Foto bukti: ${foto.length}${foto.filter(Boolean).length ? ` (${foto.filter(Boolean).join("; ")})` : ""}`);
  return baris.join("\n");
}

function adaBahan(tanggal: string, jejak: Jejak | undefined): boolean {
  return (
    teksCatatan(tanggal).length > 0 ||
    q.foto.all(tanggal).length > 0 ||
    Boolean(jejak && (jejak.commit.length || jejak.log.length || jejak.sesi.length || jejak.tk))
  );
}

function rapikanDraft(data: unknown, header: string[]): Draft {
  const obj = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {};
  const draft: Draft = {};
  for (const kolom of header) {
    if (!kolomDisusun(kolom)) continue;
    const v = obj[kolom];
    draft[kolom] = typeof v === "string" && v.trim() ? v.trim() : `[ISI: ${kolom}]`;
  }
  return draft;
}

function teksDraft(tanggal: string, draft: Draft): string {
  const jejak = bacaJejak(tanggal);
  const nFoto = q.foto.all(tanggal).length;
  const nCommit = jejak?.commit.filter((c) => c.link).length ?? 0;
  return [
    `Draft logbook ${labelTanggal(tanggal)}${jejak ? ` (bahan: ${jejak.sumber ?? "laptop"})` : ""}`,
    "",
    ...Object.entries(draft).map(([k, v]) => `${k}: ${v}`),
    "",
    `Bukti saat ditulis: ${nFoto} foto, ${nCommit} link commit.`,
    `Koreksi: "tambahin: ...", "ubah: ...", "hapus: ...". Balas "oke" untuk menulis ke Sheet.`,
  ].join("\n");
}

async function susunIsi(tanggal: string, header: string[]): Promise<Draft> {
  const kolomIsi = header.filter(kolomDisusun);
  const data = await completeJson(
    "logbook",
    [
      {
        role: "system",
        content: `Kamu menyusun satu baris logbook harian MBKM (Kampus Berdampak) dari bahan kerja. ${GAYA}
Detail proyek TK tidak boleh disebut selain "kerja di proyek TK".
Balas HANYA JSON objek dengan kunci persis: ${JSON.stringify(kolomIsi)}. Semua nilai string.`,
      },
      { role: "user", content: bahanTeks(tanggal, bacaJejak(tanggal)) },
    ],
    "menyusun logbook",
  );
  return rapikanDraft(data, header);
}

async function buatDraft(tanggal: string): Promise<string | undefined> {
  if (!adaBahan(tanggal, bacaJejak(tanggal))) return undefined;
  const draft = await susunIsi(tanggal, await bacaHeader());
  q.simpanDraft.run(tanggal, JSON.stringify(draft), "draft");
  tunggu("logbook", { tanggal }, DRAFT_BERLAKU_MS);
  return teksDraft(tanggal, draft);
}

export async function terimaJejak(data: unknown, sumber: "laptop" | "github"): Promise<string> {
  const jejak = validasiJejak(data);
  if (!jejak) throw new Error("jejak tidak valid");
  const simpan: JejakDenganSumber = { ...jejak, sumber };
  q.simpanJejak.run(jejak.tanggal, sumber, JSON.stringify(simpan));
  const langsung = await tulisLangsung(jejak.tanggal);
  if (langsung) {
    await kirimPemilik(`Logbook ${tanggalPanjang(jejak.tanggal)} diperbarui dengan jejak kerja (${sumber}).\n${langsung}`);
    return "ditulis langsung";
  }
  if (bacaDraft(jejak.tanggal)?.status === "ditulis") return "sudah ditulis";
  const teks = await buatDraft(jejak.tanggal);
  if (teks) await kirimPemilik(teks);
  return teks ? "draft dikirim" : "tidak ada bahan";
}

export async function catatKegiatan(teks: string): Promise<string | undefined> {
  if (!catatanLogbook(teks)) return undefined;
  const tanggal = tanggalWIB();
  q.tambahCatatan.run(tanggal, teks.slice(0, 1000));
  return `Dicatat untuk logbook ${labelTanggal(tanggal)}. /logbook batal untuk menghapus.${await tulisSesudahUbah(tanggal)}`;
}

export async function simpanFoto(daftar: Uint8Array[], keterangan: string): Promise<string> {
  const tanggal = tanggalWIB();
  const dir = join(config.dataDir, "logbook", tanggal);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const baru = daftar.map((data, i) => {
    const path = join(dir, `${Date.now()}-${i}.jpg`);
    writeFileSync(path, data, { mode: 0o600 });
    return { path, id: Number(q.tambahFoto.run(tanggal, path, keterangan.slice(0, 300)).lastInsertRowid) };
  });
  if (keterangan.trim()) q.tambahCatatan.run(tanggal, `(foto) ${keterangan.slice(0, 1000)}`);
  const disimpan = `${baru.length > 1 ? `${baru.length} foto` : "Foto"} bukti disimpan untuk logbook ${labelTanggal(tanggal)}.`;
  if (!googleSiap()) return disimpan;

  // Gagal unggah tidak apa-apa: drive_link tetap kosong dan diunggah ulang saat logbook ditulis.
  try {
    const nama: string[] = [];
    const urutanAwal = q.foto.all(tanggal).length - baru.length;
    await sambil("logbook", "mengunggah foto", async () => {
      for (const [i, f] of baru.entries()) {
        const n = namaFoto(tanggal, urutanAwal + i + 1, topikFoto(tanggal, keterangan));
        q.setLinkFoto.run(await unggahFoto(f.path, n, tanggal), f.id);
        nama.push(n);
      }
    });
    const folder = `https://drive.google.com/drive/folders/${await folderFoto(tanggal)}`;
    const tulis = await tulisSesudahUbah(tanggal, Boolean(keterangan.trim()));
    return `${disimpan}\nDi Drive:\n${nama.map((n) => `- ${n}`).join("\n")}\n${folder}${tulis}`;
  } catch (err) {
    console.error(err);
    return `${disimpan} Unggah ke Drive gagal, nanti dicoba lagi saat logbook ditulis.`;
  }
}

export async function koreksiDraft(teks: string): Promise<string | undefined> {
  const m = KOREKSI.exec(teks);
  const pending = ambil("logbook") as { tanggal?: string } | undefined;
  if (!m || !pending?.tanggal) return undefined;
  const d = bacaDraft(pending.tanggal);
  if (!d || d.status !== "draft") return undefined;
  const data = await completeJson(
    "logbook",
    [
      {
        role: "system",
        content: `Perbarui draft logbook (JSON) sesuai instruksi. Ubah hanya bagian yang diminta, kolom lain tetap. ${GAYA}
Balas HANYA JSON dengan kunci yang sama persis.`,
      },
      { role: "user", content: `Draft:\n${JSON.stringify(d.isi, null, 2)}\n\nInstruksi: ${m[1]}: ${m[2]}` },
    ],
    "mengoreksi draft",
  );
  const draft = rapikanDraft(data, Object.keys(d.isi));
  q.simpanDraft.run(pending.tanggal, JSON.stringify(draft), "draft");
  tunggu("logbook", { tanggal: pending.tanggal }, DRAFT_BERLAKU_MS);
  return teksDraft(pending.tanggal, draft);
}

async function linkFoto(tanggal: string): Promise<string[]> {
  const link: string[] = [];
  for (const [i, f] of q.foto.all(tanggal).entries()) {
    let l = f.drive_link ? String(f.drive_link) : "";
    if (!l) {
      l = await unggahFoto(String(f.path), namaFoto(tanggal, i + 1, topikFoto(tanggal, String(f.keterangan))), tanggal);
      q.setLinkFoto.run(l, Number(f.id));
    }
    link.push(l);
  }
  return link;
}

// Kolom kegiatan yang isinya diketik sendiri di Sheet (bukan tulisan bot terakhir), jadi tidak boleh ditimpa.
function selDiisiSendiri(isi: string[][], header: string[], baris: number, tanggal: string): string[] {
  const tulisanBot = JSON.parse(getKv(`logbook_sheet_${tanggal}`) ?? "{}") as Draft;
  return header.filter((k, kol) => {
    const v = (isi[baris]?.[kol] ?? "").trim();
    return kolomDisusun(k) && v !== "" && v !== (tulisanBot[k] ?? "").trim();
  });
}

// Tulis langsung: tiap ada catatan, foto, atau jejak baru, kolom kegiatan di baris tanggal itu disusun ulang
// dari semua bahan hari itu lalu ditulis. Tanpa draft dan "oke". undefined kalau Sheet belum diatur atau
// tanggalnya tidak ada di Sheet (alur draft dipakai sebagai gantinya). susun=false hanya mengisi Dokumentasi.
async function tulisLangsung(tanggal: string, susun = true): Promise<string | undefined> {
  if (!googleSiap() || !process.env.LOGBOOK_SHEET_ID) return undefined;
  const isi = await bacaIsiSheet();
  const header = (isi[0] ?? []).map((h) => h.trim());
  const posisi = cariBaris(isi, tanggal);
  if (!posisi) return undefined;

  const ubah: { range: string; values: string[][] }[] = [];
  const pesan: string[] = [];
  const terisi = selDiisiSendiri(isi, header, posisi.baris, tanggal);
  if (susun && terisi.length) {
    pesan.push(`Kolom ${terisi.join(", ")} untuk ${tanggalPanjang(tanggal)} sudah kamu isi sendiri di Sheet, jadi tidak ditimpa.`);
  } else if (susun) {
    const kolom = header.filter(kolomDisusun);
    const baru = adaBahan(tanggal, bacaJejak(tanggal))
      ? await susunIsi(tanggal, header)
      : Object.fromEntries(kolom.map((k) => [k, ""]));
    header.forEach((k, kol) => {
      if (kolomDisusun(k)) ubah.push({ range: sel(kol, posisi.baris), values: [[baru[k] ?? ""]] });
    });
    setKv(`logbook_sheet_${tanggal}`, JSON.stringify(baru));
    q.simpanDraft.run(tanggal, JSON.stringify(baru), "ditulis");
    const teks = kolom.map((k) => baru[k]).filter(Boolean).join(" | ");
    pesan.push(teks ? `Ditulis ke Sheet (${tanggalPanjang(tanggal)}): ${teks}` : `Kolom kegiatan ${tanggalPanjang(tanggal)} di Sheet dikosongkan.`);
  }

  const kBukti = header.findIndex((k) => KOLOM_BUKTI.test(k));
  const kosongDok = kBukti >= 0 && !(isi[posisi.awalMinggu]?.[kBukti] ?? "").trim();
  if (kosongDok && (await linkFoto(tanggal)).length > 0) {
    ubah.push({ range: sel(kBukti, posisi.awalMinggu), values: [[`https://drive.google.com/drive/folders/${await folderFoto(tanggal)}`]] });
    pesan.push("Kolom Dokumentasi minggu ini diisi link folder Drive.");
  }
  if (ubah.length) await ubahSel(ubah);
  return pesan.length ? pesan.join("\n") : undefined;
}

// Dipakai setelah catatan atau foto masuk. Gagal menulis tidak membuat catatan hilang.
async function tulisSesudahUbah(tanggal: string, susun = true): Promise<string> {
  try {
    const hasil = await sambil("logbook", "menulis ke Sheet", () => tulisLangsung(tanggal, susun));
    return hasil ? `\n${hasil}` : "";
  } catch (err) {
    console.error(err);
    return "\nGagal menulis ke Sheet. Catatan tetap tersimpan; coba lagi nanti dengan /logbook buat.";
  }
}

async function tulisKeSheet(tanggal: string): Promise<string> {
  const d = bacaDraft(tanggal);
  if (!d) return "Draft tidak ditemukan.";
  if (d.status === "ditulis") return "Logbook tanggal itu sudah ditulis.";
  const isi = await bacaIsiSheet();
  const header = (isi[0] ?? []).map((h) => h.trim());
  if (!header.some(Boolean)) throw new Error("baris judul sheet logbook kosong");
  const posisi = cariBaris(isi, tanggal);
  const kosong = (baris: number, kolom: number) => !(isi[baris]?.[kolom] ?? "").trim();

  const terisi = posisi ? selDiisiSendiri(isi, header, posisi.baris, tanggal) : [];
  if (terisi.length) {
    return `Kolom ${terisi.join(", ")} untuk ${tanggalPanjang(tanggal)} di Sheet sudah terisi, tidak ditimpa. Kosongkan dulu di Sheet, lalu kirim /logbook draft dan balas oke.`;
  }

  const fotoLink = await linkFoto(tanggal);
  const sisa = Object.values(d.isi).filter((v) => v.includes("[ISI:")).length;
  const catatanSisa = sisa ? ` Masih ada ${sisa} kolom [ISI: ...], lengkapi langsung di Sheet.` : "";

  if (!posisi) {
    const commit = (bacaJejak(tanggal)?.commit ?? []).flatMap((c) => (c.link ? [c.link] : []));
    await tambahBaris(
      header.map((k) => {
        if (KOLOM_TANGGAL.test(k)) return tanggalPanjang(tanggal);
        if (KOLOM_BUKTI.test(k)) return [...fotoLink, ...commit].join("\n");
        return kolomDisusun(k) ? (d.isi[k] ?? "") : "";
      }),
    );
    q.simpanDraft.run(tanggal, JSON.stringify(d.isi), "ditulis");
    return `Tanggal ${tanggalPanjang(tanggal)} tidak ada di Sheet, jadi logbook ditambahkan sebagai baris baru di bawah.${catatanSisa}`;
  }

  const ubah = header.flatMap((k, kol) => (kolomDisusun(k) ? [{ range: sel(kol, posisi.baris), values: [[d.isi[k] ?? ""]] }] : []));
  // Dokumentasi di-merge per minggu: isinya link folder Drive "Minggu ke-N", diisi sekali saat masih kosong.
  const kBukti = header.findIndex((k) => KOLOM_BUKTI.test(k));
  const isiDokumentasi = kBukti >= 0 && fotoLink.length > 0 && kosong(posisi.awalMinggu, kBukti);
  if (isiDokumentasi) {
    const folder = `https://drive.google.com/drive/folders/${await folderFoto(tanggal)}`;
    ubah.push({ range: sel(kBukti, posisi.awalMinggu), values: [[folder]] });
  }
  await ubahSel(ubah);
  setKv(`logbook_sheet_${tanggal}`, JSON.stringify(d.isi));
  q.simpanDraft.run(tanggal, JSON.stringify(d.isi), "ditulis");
  return `Logbook ${tanggalPanjang(tanggal)} ditulis ke Sheet baris ${posisi.baris + 1}.${isiDokumentasi ? " Kolom Dokumentasi minggu ini diisi link folder Drive." : ""}${catatanSisa}`;
}

daftarKonfirmasi("logbook", {
  ya: (data) => sambil("logbook", "menulis ke Sheet", () => tulisKeSheet(String((data as { tanggal?: string }).tanggal))),
  tidak: () => 'Oke, draft tidak ditulis. Kirim "/logbook draft" untuk memunculkannya lagi.',
});

export async function perintahLogbook(arg: string): Promise<string> {
  const hariIni = tanggalWIB();
  if (arg === "batal") {
    const r = q.hapusCatatanTerakhir.get(hariIni);
    if (!r) return "Belum ada catatan logbook hari ini.";
    return `Dihapus dari logbook: ${String(r.teks)}${await tulisSesudahUbah(hariIni)}`;
  }
  if (arg === "draft") {
    const t = q.draftTerakhir.get();
    if (!t) return "Tidak ada draft yang belum ditulis.";
    const tanggal = String(t.tanggal);
    const d = bacaDraft(tanggal);
    if (!d) return "Draft tidak ditemukan.";
    tunggu("logbook", { tanggal }, DRAFT_BERLAKU_MS);
    return teksDraft(tanggal, d.isi);
  }
  if (arg === "buat" || arg === "kemarin") {
    const tanggal = arg === "buat" ? hariIni : geserHari(hariIni, -1);
    if (!googleSiap()) return "Google belum disambungkan.";
    if (!adaBahan(tanggal, bacaJejak(tanggal))) return "Belum ada bahan untuk tanggal itu.";
    return (await sambil("logbook", "menulis ke Sheet", () => tulisLangsung(tanggal))) ?? (await buatDraft(tanggal)) ?? "";
  }
  const catatan = teksCatatan(hariIni);
  const foto = q.foto.all(hariIni).length;
  return [
    `Logbook ${labelTanggal(hariIni)}: ${catatan.length} catatan, ${foto} foto.`,
    ...catatan.map((c) => `- ${c}`),
    "",
    "/logbook batal - hapus catatan terakhir hari ini",
    "/logbook buat - tulis ulang hari ini ke Sheet sekarang",
    "/logbook kemarin - tulis ulang kemarin ke Sheet",
    "/logbook draft - munculkan lagi draft terakhir",
  ].join("\n");
}

daftarRute("POST /jejak", async (req, res, body) => {
  if (!tokenCocok(req, process.env.JEJAK_TOKEN)) return kirimJson(res, 401, { error: "token salah" });
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return kirimJson(res, 400, { error: "json rusak" });
  }
  if (!validasiJejak(data)) return kirimJson(res, 400, { error: "jejak tidak valid" });
  kirimJson(res, 200, { ok: true });
  sambil("logbook", "menerima jejak laptop", () => terimaJejak(data, "laptop")).catch((err: unknown) =>
    console.error("jejak:", err),
  );
});

daftarTugas({
  nama: "logbook-cadangan",
  modul: "logbook",
  periode: (now) => (menitWIB(now) >= 6 * 60 ? tanggalWIB(now) : undefined),
  async jalan() {
    if (!googleSiap() || !process.env.LOGBOOK_SHEET_ID) return;
    const kemarin = geserHari(tanggalWIB(), -1);
    if (bacaJejak(kemarin)) return;
    await sambil("logbook", "draft cadangan dari GitHub", async () => {
      const commit = await commitGithub(kemarin);
      const tk = commit.some((c) => /TK_TA8/i.test(c.repo));
      const jejak: Jejak = { tanggal: kemarin, commit: commit.filter((c) => !/TK_TA8/i.test(c.repo)), log: [], sesi: [], tk };
      await terimaJejak(jejak, "github");
    });
  },
});

function mingguKe(tanggal: string): string {
  const mulai = process.env.LOGBOOK_MULAI;
  if (!mulai || !/^\d{4}-\d{2}-\d{2}$/.test(mulai)) return "[ISI: N]";
  return String(Math.floor((awalHari(tanggal) - awalHari(mulai)) / (7 * 86_400_000)) + 1);
}

export async function draftMingguan(): Promise<string> {
  const hariIni = tanggalWIB();
  // Minggu lalu, Senin sampai Minggu. Nomor minggunya tetap dihitung dari hari Jumat.
  const senin = geserHari(hariIni, -((hariKe(hariIni) + 6) % 7) - 7);
  const harian = q.draftRentang.all(senin, geserHari(senin, 7)).map((r) => `${String(r.tanggal)}: ${String(r.isi)}`);
  const n = mingguKe(geserHari(senin, 4));
  if (harian.length === 0) return `Kegiatan Minggu ke-${n}: belum ada logbook harian di minggu itu.`;
  const isi = await complete(
    "logbook",
    [
      {
        role: "system",
        content: `Susun bagian "Kegiatan Minggu ke-${n}" untuk BAB III laporan akhir MBKM dari logbook harian. ${GAYA}
Format teks biasa dengan judul bagian persis: Deskripsi Singkat, Capaian Kegiatan, Perangkat Keras, Perangkat Lunak, Materi, Tugas.`,
      },
      { role: "user", content: harian.join("\n") },
    ],
    "menyusun draft mingguan",
  );
  return `Kegiatan Minggu ke-${n}\n\n${isi}`;
}

daftarTugas({
  nama: "logbook-mingguan",
  modul: "logbook",
  // Senin jam 10, supaya bahan akhir pekan (termasuk jejak laptop hari Minggu) sempat masuk.
  periode: (now) => (hariKe(tanggalWIB(now)) === 1 && menitWIB(now) >= 10 * 60 ? tanggalWIB(now) : undefined),
  async jalan() {
    await kirimPemilik(await draftMingguan());
  },
});
