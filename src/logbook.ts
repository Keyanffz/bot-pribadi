import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { completeJson, complete } from "./ai.ts";
import { config } from "./config.ts";
import { db, getKv, setKv } from "./db.ts";
import { google, googleSiap } from "./google.ts";
import type { Jejak } from "./jejak-kumpul.ts";
import { kirimPemilik } from "./kirim.ts";
import { ambil, daftarKonfirmasi, tunggu } from "./konfirmasi.ts";
import { daftarTugas } from "./penjadwal.ts";
import { daftarRute, kirimJson, tokenCocok } from "./server.ts";
import { sambil } from "./status.ts";
import { awalHari, geserHari, hariKe, labelTanggal, menitWIB, tanggalWIB } from "./waktu.ts";

const DRAFT_BERLAKU_MS = 48 * 3600_000;
const KOLOM_TANGGAL = /tanggal|tgl|date/i;
const KOLOM_BUKTI = /bukti|dokumentasi|lampiran|tautan|link/i;
const CATATAN = /^(tadi\s|logbook:?\s|kegiatan:?\s|log:\s?)/i;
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

function bacaDraft(tanggal: string): { isi: Draft; status: string } | undefined {
  const r = q.draft.get(tanggal);
  return r ? { isi: JSON.parse(String(r.isi)) as Draft, status: String(r.status) } : undefined;
}

function sheetId(): string {
  const id = process.env.LOGBOOK_SHEET_ID;
  if (!id) throw new Error("LOGBOOK_SHEET_ID belum diisi");
  return id;
}

function rentang(sel: string): string {
  const tab = process.env.LOGBOOK_SHEET_TAB;
  return encodeURIComponent(tab ? `'${tab.replace(/'/g, "''")}'!${sel}` : sel);
}

async function bacaHeader(): Promise<string[]> {
  const data = await google<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${sheetId()}/values/${rentang("1:1")}`,
  );
  const header = (data.values?.[0] ?? []).map((h) => h.trim()).filter(Boolean);
  if (header.length === 0) throw new Error("baris judul sheet logbook kosong");
  return header;
}

async function tambahBaris(nilai: string[]): Promise<void> {
  await google(
    `https://sheets.googleapis.com/v4/spreadsheets/${sheetId()}/values/${rentang("A1")}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    { method: "POST", json: { values: [nilai] } },
  );
}

async function folderDrive(): Promise<string> {
  const ada = getKv("logbook_drive_folder");
  if (ada) return ada;
  const f = await google<{ id: string }>("https://www.googleapis.com/drive/v3/files", {
    method: "POST",
    json: { name: "Logbook MBKM", mimeType: "application/vnd.google-apps.folder" },
  });
  setKv("logbook_drive_folder", f.id);
  return f.id;
}

async function unggahFoto(path: string, nama: string): Promise<string> {
  const batas = `batas${Date.now()}`;
  const meta = JSON.stringify({ name: nama, parents: [await folderDrive()] });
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
    if (KOLOM_TANGGAL.test(kolom) || KOLOM_BUKTI.test(kolom)) continue;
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

async function buatDraft(tanggal: string): Promise<string | undefined> {
  const jejak = bacaJejak(tanggal);
  if (!adaBahan(tanggal, jejak)) return undefined;
  const header = await bacaHeader();
  const kolomIsi = header.filter((k) => !KOLOM_TANGGAL.test(k) && !KOLOM_BUKTI.test(k));
  const data = await completeJson(
    "logbook",
    [
      {
        role: "system",
        content: `Kamu menyusun satu baris logbook harian MBKM (Kampus Berdampak) dari bahan kerja. ${GAYA}
Detail proyek TK tidak boleh disebut selain "kerja di proyek TK".
Balas HANYA JSON objek dengan kunci persis: ${JSON.stringify(kolomIsi)}. Semua nilai string.`,
      },
      { role: "user", content: bahanTeks(tanggal, jejak) },
    ],
    "menyusun draft logbook",
  );
  const draft = rapikanDraft(data, header);
  q.simpanDraft.run(tanggal, JSON.stringify(draft), "draft");
  tunggu("logbook", { tanggal }, DRAFT_BERLAKU_MS);
  return teksDraft(tanggal, draft);
}

export async function terimaJejak(data: unknown, sumber: "laptop" | "github"): Promise<string> {
  const jejak = validasiJejak(data);
  if (!jejak) throw new Error("jejak tidak valid");
  if (bacaDraft(jejak.tanggal)?.status === "ditulis") return "sudah ditulis";
  const simpan: JejakDenganSumber = { ...jejak, sumber };
  q.simpanJejak.run(jejak.tanggal, sumber, JSON.stringify(simpan));
  const teks = await buatDraft(jejak.tanggal);
  if (teks) await kirimPemilik(teks);
  return teks ? "draft dikirim" : "tidak ada bahan";
}

export function catatKegiatan(teks: string): string | undefined {
  if (!CATATAN.test(teks)) return undefined;
  const tanggal = tanggalWIB();
  q.tambahCatatan.run(tanggal, teks.slice(0, 1000));
  return `Dicatat untuk logbook ${labelTanggal(tanggal)}. /logbook batal untuk menghapus.`;
}

export function simpanFoto(data: Uint8Array, keterangan: string): string {
  const tanggal = tanggalWIB();
  const dir = join(config.dataDir, "logbook", tanggal);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, `${Date.now()}.jpg`);
  writeFileSync(path, data, { mode: 0o600 });
  q.tambahFoto.run(tanggal, path, keterangan.slice(0, 300));
  if (keterangan.trim()) q.tambahCatatan.run(tanggal, `(foto) ${keterangan.slice(0, 1000)}`);
  return `Foto bukti disimpan untuk logbook ${labelTanggal(tanggal)}.`;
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

async function tulisKeSheet(tanggal: string): Promise<string> {
  const d = bacaDraft(tanggal);
  if (!d) return "Draft tidak ditemukan.";
  if (d.status === "ditulis") return "Logbook tanggal itu sudah ditulis.";
  const header = await bacaHeader();

  const link: string[] = [];
  for (const f of q.foto.all(tanggal)) {
    let l = f.drive_link ? String(f.drive_link) : "";
    if (!l) {
      l = await unggahFoto(String(f.path), `logbook-${tanggal}-${f.id}.jpg`);
      q.setLinkFoto.run(l, Number(f.id));
    }
    link.push(l);
  }
  for (const c of bacaJejak(tanggal)?.commit ?? []) if (c.link) link.push(c.link);

  const baris = header.map((k) => {
    if (KOLOM_TANGGAL.test(k)) return tanggal;
    if (KOLOM_BUKTI.test(k)) return link.join("\n");
    return d.isi[k] ?? "";
  });
  await tambahBaris(baris);
  q.simpanDraft.run(tanggal, JSON.stringify(d.isi), "ditulis");
  const sisa = Object.values(d.isi).filter((v) => v.includes("[ISI:")).length;
  return `Logbook ${labelTanggal(tanggal)} ditulis ke Sheet (${link.length} link bukti).${sisa ? ` Masih ada ${sisa} kolom [ISI: ...], lengkapi langsung di Sheet.` : ""}`;
}

daftarKonfirmasi("logbook", {
  ya: (data) => sambil("logbook", "menulis ke Sheet", () => tulisKeSheet(String((data as { tanggal?: string }).tanggal))),
  tidak: () => 'Oke, draft tidak ditulis. Kirim "/logbook draft" untuk memunculkannya lagi.',
});

export async function perintahLogbook(arg: string): Promise<string> {
  const hariIni = tanggalWIB();
  if (arg === "batal") {
    const r = q.hapusCatatanTerakhir.get(hariIni);
    return r ? `Dihapus dari logbook: ${String(r.teks)}` : "Belum ada catatan logbook hari ini.";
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
    return (await buatDraft(tanggal)) ?? "Belum ada bahan untuk tanggal itu.";
  }
  const catatan = teksCatatan(hariIni);
  const foto = q.foto.all(hariIni).length;
  return [
    `Logbook ${labelTanggal(hariIni)}: ${catatan.length} catatan, ${foto} foto.`,
    ...catatan.map((c) => `- ${c}`),
    "",
    "/logbook batal - hapus catatan terakhir hari ini",
    "/logbook buat - draft hari ini sekarang",
    "/logbook kemarin - draft kemarin",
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
    if (bacaJejak(kemarin) || bacaDraft(kemarin)) return;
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
  const senin = geserHari(hariIni, -((hariKe(hariIni) + 6) % 7));
  const harian = q.draftRentang.all(senin, geserHari(senin, 7)).map((r) => `${String(r.tanggal)}: ${String(r.isi)}`);
  const n = mingguKe(hariIni);
  if (harian.length === 0) return `Kegiatan Minggu ke-${n}: belum ada logbook harian minggu ini.`;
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
  periode: (now) => (hariKe(tanggalWIB(now)) === 5 && menitWIB(now) >= 17 * 60 ? tanggalWIB(now) : undefined),
  async jalan() {
    await kirimPemilik(await draftMingguan());
  },
});
