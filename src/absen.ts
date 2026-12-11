import { db, getKv, setKv } from "./db.ts";
import { kirimPemilik, type Tombol } from "./kirim.ts";
import { daftarTugas } from "./penjadwal.ts";
import type { Balasan } from "./core.ts";
import { hariKe, labelTanggal, menitWIB, tanggalWIB } from "./waktu.ts";

// Presensi online SiAdin (mhs.dinus.ac.id/akademik/presensiOnline). Bot hanya memberi tahu kalau dosen sudah
// membuka absen, dan menekan tombol yang sama dengan di situs kalau pemilik menekan tombol di Telegram.
const API = "https://api.dinus.ac.id/api/v1/siadin/";
const SUFIKS = { online: "online", matr: "online-matr", sa: "online-sa" } as const;
type Jenis = keyof typeof SUFIKS;
const JENIS = Object.keys(SUFIKS) as Jenis[];

// Senin-Sabtu, tiap 2 menit; ~1.000 permintaan sehari. ponytail: jendela tetap, ambil dari get-jadwal-hari-ini kalau perlu lebih hemat.
const BUKA_MENIT = 7 * 60;
const TUTUP_MENIT = 19 * 60;
const SELANG_MENIT = 2;
const INGAT_MENIT = 15;
// Absen otomatis jalan segini menit setelah bot melihat absen dibuka, kalau pemilik belum menekan tombol. ponytail: nilai tetap, jadikan env kalau perlu diatur.
const OTOMATIS_MENIT = 1;
const BLOKIR_MS = 6 * 3600_000;
const GALAT_MS = 3 * 3600_000;

export type Sesi = {
  jenis: Jenis;
  id: string;
  idMaster: unknown;
  kdds: unknown;
  matkul: string;
  kelas: string;
  mulai?: number;
  selesai?: number;
  persen: number;
  dibuka: boolean;
  hadir: boolean;
};

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : undefined);
const teks = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : "");
// Nilai kosong/tak dikenal jadi NaN, supaya tombol absen tidak muncul gara-gara format yang tidak dipahami.
const angka = (v: unknown) => (v === null || v === undefined || v === "" || typeof v === "boolean" ? NaN : Number(v));

function menit(v: unknown): number | undefined {
  const m = /(\d{1,2})[:.](\d{2})/.exec(teks(v));
  return m ? Number(m[1]) * 60 + Number(m[2]) : undefined;
}

const jam = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}.${String(m % 60).padStart(2, "0")}`;

// Aturan tombol mengikuti situs: jam_kul 0 = "Belum Jadwalnya" (dosen belum membuka), is_attend 0 = "Presensi Sekarang".
export function parseSesi(jenis: Jenis, v: unknown): Sesi | undefined {
  const r = rec(v);
  const id = teks(r?.id_master);
  const matkul = teks(r?.nmmk);
  if (!r || !id || !matkul) return undefined;
  return {
    jenis,
    id,
    idMaster: r.id_master,
    kdds: r.kdds,
    matkul,
    kelas: teks(r.klpk),
    mulai: menit(r.jam_mulai),
    selesai: menit(r.jam_selesai),
    persen: Math.round(Number(r.prsn_hadir) || 0),
    hadir: angka(r.is_attend) > 0,
    dibuka: angka(r.jam_kul) > 0 && angka(r.is_attend) === 0,
  };
}

export const siap = () => Boolean(process.env.SIADIN_NIM && process.env.SIADIN_PASSWORD);

let token: string | undefined;
let masukJalan: Promise<string> | undefined;

async function masuk(): Promise<string> {
  const res = await fetch(`${API}login`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ username: process.env.SIADIN_NIM, password: process.env.SIADIN_PASSWORD }),
    signal: AbortSignal.timeout(20_000),
  });
  // Password salah jangan diulang tiap 2 menit: akun bisa terkunci. Polling berhenti sampai BLOKIR_MS lewat.
  if ([400, 401, 403, 422].includes(res.status)) {
    setKv("absen:blokir", String(Date.now() + BLOKIR_MS));
    throw new Error("login SiAdin ditolak (cek SIADIN_NIM dan SIADIN_PASSWORD). Polling absen berhenti 6 jam.");
  }
  if (!res.ok) throw new Error(`login SiAdin gagal (HTTP ${res.status})`);
  const data = rec(rec(await res.json())?.data);
  const nilai = data?.access_token ?? data?.token ?? data?.accessToken;
  if (typeof nilai !== "string" || !nilai) throw new Error(`format login SiAdin tak dikenal (kunci: ${Object.keys(data ?? {}).join(", ") || "kosong"})`);
  setKv("absen:blokir", "0");
  return nilai;
}

const masukSekali = () => (masukJalan ??= masuk().finally(() => (masukJalan = undefined)));

async function panggil(path: string, init: RequestInit = {}, ulang = true): Promise<unknown> {
  token ??= await masukSekali();
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, accept: "application/json", ...(init.body ? { "content-type": "application/json" } : {}) },
    signal: AbortSignal.timeout(20_000),
  });
  if ((res.status === 401 || res.status === 403) && ulang) {
    token = undefined;
    return panggil(path, init, false);
  }
  if (!res.ok) {
    const pesan = teks(rec(await res.json().catch(() => undefined))?.message).slice(0, 120);
    throw new Error(`SiAdin ${path} HTTP ${res.status}${pesan ? `: ${pesan}` : ""}`);
  }
  return res.json();
}

async function daftar(jenis: Jenis): Promise<Sesi[]> {
  const data = rec(rec(await panggil(`get-krs-${SUFIKS[jenis]}`))?.data);
  if (!data) throw new Error(`format get-krs-${SUFIKS[jenis]} tak dikenal`);
  if (data.is_show === 0) return [];
  const jadwal = Array.isArray(data.jadwal) ? data.jadwal : [];
  const sesi = jadwal.flatMap((j) => parseSesi(jenis, j) ?? []);
  if (jadwal.length > 0 && sesi.length === 0) throw new Error(`format jadwal ${jenis} tak dikenal (kunci: ${Object.keys(rec(jadwal[0]) ?? {}).join(", ")})`);
  return sesi;
}

export async function ambilSesi(): Promise<Sesi[]> {
  token ??= await masukSekali();
  return (await Promise.all(JENIS.map(daftar))).flat();
}

const tombolSesi = (s: Sesi): Tombol => ({ teks: `✅ Absen ${s.matkul}`.slice(0, 60), data: `absen:${s.jenis}:${s.id}` });

export function teksAbsen(sesi: Sesi[]): string {
  if (sesi.length === 0) return "Belum ada presensi hari ini.";
  const baris = sesi.map((s) => {
    const waktu = s.mulai === undefined ? "" : ` ${jam(s.mulai)}${s.selesai === undefined ? "" : `–${jam(s.selesai)}`}`;
    const status = s.hadir ? "✅ sudah absen" : s.dibuka ? "🟢 absen dibuka" : "⏳ belum dibuka dosen";
    return `• ${s.matkul}${s.kelas ? ` (${s.kelas})` : ""}${waktu}\n  kehadiran ${s.persen}% · ${status}`;
  });
  return ["📋 Presensi hari ini", ...baris].join("\n");
}

const sedangAbsen = new Set<string>();

// Data sesi diambil ulang tepat sebelum menekan, jadi tombol lama di chat tidak bisa absen sesi yang sudah lain statusnya.
export async function absen(jenis: Jenis, id: string): Promise<string> {
  const kunci = `${jenis}:${id}`;
  if (sedangAbsen.has(kunci)) return "Absen sedang diproses.";
  sedangAbsen.add(kunci);
  try {
    const s = (await ambilSesi()).find((x) => x.jenis === jenis && x.id === id);
    if (!s) return "Sesi itu sudah tidak ada di daftar presensi hari ini.";
    if (s.hadir) return `✅ ${s.matkul}: sudah tercatat hadir (${s.persen}%).`;
    if (!s.dibuka) return `⏳ ${s.matkul}: absen belum dibuka dosen.`;
    await panggil(`absensi-${SUFIKS[jenis]}`, {
      method: "POST",
      body: JSON.stringify({ comment: "", id_master: s.idMaster, kdds: s.kdds }),
    });
    const baru = (await ambilSesi()).find((x) => x.jenis === jenis && x.id === id);
    return baru?.hadir
      ? `✅ Absen ${s.matkul} tercatat. Kehadiran ${baru.persen}%.`
      : `Permintaan absen ${s.matkul} terkirim, tapi SiAdin belum menandai hadir. Cek di mhs.dinus.ac.id.`;
  } finally {
    sedangAbsen.delete(kunci);
  }
}

// Dipanggil Telegram saat tombol ditekan; undefined = bukan tombol absen.
export async function tombolAbsen(data: string): Promise<string | undefined> {
  const m = /^absen:(online|matr|sa):([\w.-]{1,40})$/.exec(data);
  if (!m) return undefined;
  // Ditekan sendiri: timer absen otomatis untuk sesi ini tidak perlu jalan lagi.
  tandaiOto.run(tanggalWIB(Date.now()), m[1] ?? "", m[2] ?? "");
  return absen(m[1] as Jenis, m[2] ?? "").catch((err: unknown) => {
    console.error("absen:", err);
    return `Absen gagal: ${err instanceof Error ? err.message : "error tak dikenal"}`;
  });
}

const tambah = db.prepare("INSERT OR IGNORE INTO absen_riwayat (tanggal, jenis, id, matkul, mulai) VALUES (?, ?, ?, ?, ?)");
const baca = db.prepare("SELECT dibuka_menit, tahu, ingat, oto FROM absen_riwayat WHERE tanggal = ? AND jenis = ? AND id = ?");
const tandaiBuka = db.prepare("UPDATE absen_riwayat SET dibuka_menit = ? WHERE tanggal = ? AND jenis = ? AND id = ?");
const tandaiTahu = db.prepare("UPDATE absen_riwayat SET tahu = 1 WHERE tanggal = ? AND jenis = ? AND id = ?");
const tandaiIngat = db.prepare("UPDATE absen_riwayat SET ingat = 1 WHERE tanggal = ? AND jenis = ? AND id = ?");
const tandaiOto = db.prepare("UPDATE absen_riwayat SET oto = 1 WHERE tanggal = ? AND jenis = ? AND id = ?");

const otomatisAktif = () => getKv("absen:otomatis") !== "0";
const teksOtomatis = () =>
  `🤖 Absen otomatis: ${otomatisAktif() ? "HIDUP" : "MATI"}. Kalau absen sudah dibuka dan ${OTOMATIS_MENIT} menit belum kamu tekan, bot absen sendiri.\nUbah: /absen otomatis mati | hidup`;

async function laporGalat(err: unknown, now: number): Promise<void> {
  if (now - Number(getKv("absen:galat") ?? 0) < GALAT_MS) return;
  setKv("absen:galat", String(now));
  await kirimPemilik(`⚠️ Cek absen SiAdin gagal: ${err instanceof Error ? err.message : "error tak dikenal"}`).catch(() => {});
}

type Kunci = readonly [string, Jenis, string];

// Satu percobaan per sesi; kalau gagal, pesannya membawa tombol supaya pemilik bisa menekan sendiri.
async function otomatis(s: Sesi, kunci: Kunci): Promise<void> {
  const b = baca.get(...kunci) as { oto: number } | undefined;
  if (!b || b.oto || !otomatisAktif()) return;
  tandaiOto.run(...kunci);
  const hasil = await absen(s.jenis, s.id).catch((err: unknown) => `Absen gagal: ${err instanceof Error ? err.message : "error tak dikenal"}`);
  await kirimPemilik(`🤖 Absen otomatis: ${hasil}`, hasil.startsWith("✅") ? undefined : [tombolSesi(s)]).catch((err: unknown) => console.error(err));
}

export async function cekSesi(now = Date.now()): Promise<void> {
  let sesi: Sesi[];
  try {
    sesi = await ambilSesi();
  } catch (err) {
    console.error("absen:", err);
    await laporGalat(err, now);
    return;
  }
  if (getKv("absen:galat") !== "0") setKv("absen:galat", "0");
  const tgl = tanggalWIB(now);
  const kini = menitWIB(now);
  for (const s of sesi) {
    const kunci: Kunci = [tgl, s.jenis, s.id];
    tambah.run(...kunci, s.matkul, s.mulai ?? null);
    const b = baca.get(...kunci) as { dibuka_menit: number | null; tahu: number; ingat: number; oto: number } | undefined;
    if (!b) continue;
    if ((s.dibuka || s.hadir) && b.dibuka_menit === null) tandaiBuka.run(kini, ...kunci);
    if (s.dibuka && !b.tahu) {
      await kirimPemilik(
        `🟢 Absen ${s.matkul} sudah dibuka! Kehadiran ${s.persen}%.${otomatisAktif() ? `\nKalau ${OTOMATIS_MENIT} menit belum kamu tekan, bot absen otomatis.` : ""}`,
        [tombolSesi(s)],
      );
      tandaiTahu.run(...kunci);
      // Polling tiap 2 menit terlalu jarang untuk tenggat 1 menit, jadi pakai timer; polling berikutnya jadi cadangan kalau bot restart.
      setTimeout(() => void otomatis(s, kunci).catch((err: unknown) => console.error("absen:", err)), OTOMATIS_MENIT * 60_000).unref();
    } else if (!s.dibuka && !s.hadir && !b.ingat && s.mulai !== undefined && kini >= s.mulai + INGAT_MENIT && kini < (s.selesai ?? s.mulai + 24 * 60)) {
      await kirimPemilik(`⏳ ${s.matkul} sudah mulai ${kini - s.mulai} menit, tapi absen belum dibuka dosen.`);
      tandaiIngat.run(...kunci);
    }
    if (s.dibuka && !b.oto && b.dibuka_menit !== null && kini >= b.dibuka_menit + OTOMATIS_MENIT) await otomatis(s, kunci);
  }
}

export function periodeAbsen(now: number): string | undefined {
  const tgl = tanggalWIB(now);
  const m = menitWIB(now);
  if (hariKe(tgl) === 0 || m < BUKA_MENIT || m >= TUTUP_MENIT) return undefined;
  return `${tgl} ${Math.floor(m / SELANG_MENIT)}`;
}

daftarTugas({
  nama: "absen-cek",
  modul: "absen",
  periode: (now) => (siap() && now >= Number(getKv("absen:blokir") ?? 0) ? periodeAbsen(now) : undefined),
  jalan: () => cekSesi(),
});

const riwayat = db.prepare("SELECT tanggal, matkul, mulai, dibuka_menit FROM absen_riwayat ORDER BY tanggal DESC, rowid DESC LIMIT 15");

export function teksRiwayat(): string {
  const baris = riwayat.all().map((r) => {
    const mulai = r.mulai === null ? "?" : jam(Number(r.mulai));
    const buka = r.dibuka_menit === null ? "tidak terlihat dibuka" : `dibuka ${jam(Number(r.dibuka_menit))}`;
    return `• ${labelTanggal(String(r.tanggal))} ${String(r.matkul)}: jadwal ${mulai}, ${buka}`;
  });
  return baris.length ? `🗂 Riwayat absen (jam dibuka = saat bot pertama melihatnya, selang 2 menit)\n${baris.join("\n")}` : "Belum ada riwayat absen.";
}

export function perintahAbsen(input: string): Promise<Balasan> | undefined {
  const m = /^\/absen(?:\s+(.*))?$/i.exec(input.trim());
  if (!m) return undefined;
  return (async (): Promise<Balasan> => {
    if (!siap()) return { teks: "SIADIN_NIM dan SIADIN_PASSWORD belum diisi di env bot." };
    const arg = m[1]?.trim().toLowerCase() ?? "";
    if (arg === "riwayat") return { teks: teksRiwayat() };
    if (arg.startsWith("otomatis")) {
      const pilih = arg.slice("otomatis".length).trim();
      if (pilih === "mati" || pilih === "hidup") setKv("absen:otomatis", pilih === "hidup" ? "1" : "0");
      return { teks: teksOtomatis() };
    }
    try {
      const sesi = await ambilSesi();
      return { teks: `${teksAbsen(sesi)}\n\n${teksOtomatis().split("\n")[0]}`, tombol: sesi.filter((s) => s.dibuka).map(tombolSesi) };
    } catch (err) {
      console.error("absen:", err);
      return { teks: `Gagal membaca SiAdin: ${err instanceof Error ? err.message : "error tak dikenal"}` };
    }
  })();
}
