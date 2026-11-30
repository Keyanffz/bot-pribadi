// Pengaturan bot yang bisa diubah dari chat (/setel). Disimpan di kv dan menimpa .env / config/radar.json
// tanpa restart. Hanya kunci di bawah yang boleh: API key, alamat server, dan token sengaja tidak bisa diubah.
import { aiBaseUrl, aiKey, pasangTimpa } from "./config.ts";
import { db, getKv, setKv } from "./db.ts";
import { daftarKonfirmasi, tunggu } from "./konfirmasi.ts";

const MODUL_AI = ["chat", "keuangan", "jadwal", "logbook", "radar", "loker", "suara", "gambar"];
const MODUL_BATAS = ["chat", "keuangan", "jadwal", "logbook", "radar", "loker"];
export const GRUP_RADAR = ["id", "en", "x", "threads", "hn"] as const;
type Grup = (typeof GRUP_RADAR)[number];

const BOLEH = /^(AI_MODEL(_[A-Z]+)?|AI_REASONING(_[A-Z]+)?|BATAS_TOKEN_[A-Z]+|GAYA_CHAT)$/;
const hapusKv = db.prepare("DELETE FROM kv WHERE key = ?");
const semuaSetel = db.prepare("SELECT key, value FROM kv WHERE key LIKE 'setel:%' AND key NOT IN ('setel:sebelum', 'setel:radar')");

// Dipakai config.ts (lewat pengait) dan chat.ts sebagai pengganti process.env untuk kunci yang boleh disetel.
export function env(nama: string): string | undefined {
  return (BOLEH.test(nama) ? getKv(`setel:${nama}`) : undefined) ?? process.env[nama];
}
pasangTimpa((nama) => (BOLEH.test(nama) ? getKv(`setel:${nama}`) : undefined));

export type UbahRadar = { tambah: Partial<Record<Grup, string[]>>; hapus: Partial<Record<Grup, string[]>>; selangMenit?: number };

export function ubahRadar(): UbahRadar {
  const isi = getKv("setel:radar");
  return isi ? (JSON.parse(isi) as UbahRadar) : { tambah: {}, hapus: {} };
}

// Perubahan disimpan sebagai selisih dari radar.json, supaya kueri baru dari deploy tetap ikut.
export function terapkanRadar<T extends { selangMenit: number; hackerNews: { kueri: string[] }; berita: { id: string[]; en: string[] }; sosmed: { x: string[]; threads: string[] } }>(c: T, u = ubahRadar()): T {
  const daftar: Record<Grup, string[]> = { id: c.berita.id, en: c.berita.en, x: c.sosmed.x, threads: c.sosmed.threads, hn: c.hackerNews.kueri };
  const hasil = {} as Record<Grup, string[]>;
  for (const g of GRUP_RADAR) {
    const buang = new Set((u.hapus[g] ?? []).map((k) => k.toLowerCase()));
    hasil[g] = [...new Set([...daftar[g], ...(u.tambah[g] ?? [])])].filter((k) => !buang.has(k.toLowerCase()));
  }
  return {
    ...c,
    selangMenit: u.selangMenit ?? c.selangMenit,
    hackerNews: { ...c.hackerNews, kueri: hasil.hn },
    berita: { id: hasil.id, en: hasil.en },
    sosmed: { ...c.sosmed, x: hasil.x, threads: hasil.threads },
  };
}

type Usulan = { kunci: string; nilai: string | null; teks: string };

const PANDUAN = `Cara pakai /setel:
/setel — lihat pengaturan yang sedang diubah
/setel model <modul|semua> <combo 9router|bawaan>
/setel batas <modul> <angka|bawaan>
/setel reasoning <modul|semua> <low|medium|high|kosong|bawaan>
/setel gaya <cara bot menjawab|bawaan>
/setel radar tambah <id|en|x|threads|hn> <kueri>
/setel radar hapus <id|en|x|threads|hn> <kueri>
/setel radar selang <menit|bawaan>
/setel radar bawaan — buang semua perubahan radar
/setel batal — kembalikan perubahan terakhir
Modul AI: ${MODUL_AI.join(", ")}.`;

function namaModul(kata: string, daftar: string[], prefix: string): string | undefined {
  if (kata === "semua") return prefix;
  return daftar.includes(kata) ? `${prefix}_${kata.toUpperCase()}` : undefined;
}

function nilaiAtauBawaan(s: string): string | null {
  return /^(bawaan|default|reset)$/i.test(s) ? null : s;
}

export function parseSetel(arg: string): Usulan | string {
  const [sub = "", a = "", ...sisa] = arg.trim().split(/\s+/);
  const b = sisa.join(" ").trim();
  const s = sub.toLowerCase();
  if (s === "model" || s === "reasoning") {
    const kunci = namaModul(a.toLowerCase(), MODUL_AI, s === "model" ? "AI_MODEL" : "AI_REASONING");
    if (!kunci || !b) return PANDUAN;
    const nilai = s === "reasoning" && /^kosong$/i.test(b) ? "" : nilaiAtauBawaan(b);
    if (s === "reasoning" && nilai && !/^(low|medium|high|minimal|none)$/i.test(nilai)) return "Reasoning harus low, medium, high, minimal, none, kosong, atau bawaan.";
    if (nilai && !/^[\w./:-]{1,80}$/.test(nilai)) return "Nama combo/model hanya boleh huruf, angka, dan . / : - _";
    return { kunci, nilai, teks: `${s} ${a.toLowerCase()} → ${nilai === null ? "bawaan (.env)" : nilai || "(kosong)"}` };
  }
  if (s === "batas") {
    const kunci = MODUL_BATAS.includes(a.toLowerCase()) ? `BATAS_TOKEN_${a.toUpperCase()}` : undefined;
    const nilai = nilaiAtauBawaan(b.replace(/[.,_]/g, "").replace(/rb$|k$/i, "000"));
    if (!kunci || (nilai !== null && !/^\d{1,9}$/.test(nilai))) return `Contoh: /setel batas radar 200000. Modul: ${MODUL_BATAS.join(", ")}.`;
    return { kunci, nilai, teks: `batas token ${a.toLowerCase()} → ${nilai === null ? "bawaan (.env)" : Number(nilai).toLocaleString("id-ID")}` };
  }
  if (s === "gaya") {
    const isi = [a, b].filter(Boolean).join(" ").trim();
    if (!isi) return PANDUAN;
    const nilai = nilaiAtauBawaan(isi);
    if (nilai && nilai.length > 500) return "Gaya maksimal 500 karakter.";
    return { kunci: "GAYA_CHAT", nilai, teks: `gaya jawaban → ${nilai ?? "bawaan"}` };
  }
  if (s === "radar") return parseRadar(a.toLowerCase(), b);
  return PANDUAN;
}

function parseRadar(aksi: string, b: string): Usulan | string {
  const u = ubahRadar();
  if (aksi === "bawaan") return { kunci: "radar", nilai: null, teks: "semua perubahan radar dibuang (kembali ke radar.json)" };
  if (aksi === "selang") {
    const nilai = nilaiAtauBawaan(b);
    if (nilai !== null && !(/^\d+$/.test(nilai) && Number(nilai) >= 15 && Number(nilai) <= 1440)) return "Selang radar 15-1440 menit.";
    const baru: UbahRadar = { ...u, selangMenit: nilai === null ? undefined : Number(nilai) };
    return { kunci: "radar", nilai: JSON.stringify(baru), teks: `radar tiap ${nilai ?? "bawaan"} menit` };
  }
  if (aksi === "tambah" || aksi === "hapus") {
    const [g = "", ...k] = b.split(/\s+/);
    const grup = g.toLowerCase() as Grup;
    const kueri = k.join(" ").trim();
    if (!GRUP_RADAR.includes(grup) || !kueri || kueri.length > 80) return `Contoh: /setel radar ${aksi} x promo claude. Grup: ${GRUP_RADAR.join(", ")}.`;
    const lawan = aksi === "tambah" ? "hapus" : "tambah";
    const baru: UbahRadar = { tambah: { ...u.tambah }, hapus: { ...u.hapus }, selangMenit: u.selangMenit };
    baru[lawan][grup] = (baru[lawan][grup] ?? []).filter((x) => x.toLowerCase() !== kueri.toLowerCase());
    baru[aksi][grup] = [...new Set([...(baru[aksi][grup] ?? []), kueri])];
    return { kunci: "radar", nilai: JSON.stringify(baru), teks: `radar ${aksi} kueri ${grup}: "${kueri}"` };
  }
  return PANDUAN;
}

function simpan(kunci: string, nilai: string | null): void {
  if (nilai === null) hapusKv.run(`setel:${kunci}`);
  else setKv(`setel:${kunci}`, nilai);
}

function tampilkan(): string {
  const baris = semuaSetel.all().map((r) => `• ${String(r.key).slice(6)} = ${String(r.value) || "(kosong)"}`);
  const u = ubahRadar();
  for (const g of GRUP_RADAR) {
    if (u.tambah[g]?.length) baris.push(`• radar ${g} +: ${u.tambah[g]?.join(", ")}`);
    if (u.hapus[g]?.length) baris.push(`• radar ${g} −: ${u.hapus[g]?.join(", ")}`);
  }
  if (u.selangMenit) baris.push(`• radar tiap ${u.selangMenit} menit`);
  return baris.length ? `Pengaturan yang diubah dari chat:\n${baris.join("\n")}\n\n/setel bantuan untuk cara mengubah.` : `Belum ada pengaturan yang diubah, semua ikut .env dan radar.json.\n\n${PANDUAN}`;
}

// Nama model yang salah membuat 9router menolak semua panggilan modul itu (404 model_not_found),
// jadi dicek ke /models sebelum ditawarkan. Gambar dan suara tidak muncul di /models, jadi tidak dicek.
export async function cekModel(modul: string, nama: string): Promise<string | undefined> {
  let ada: string[];
  try {
    const res = await fetch(`${aiBaseUrl(modul)}/models`, { headers: { authorization: `Bearer ${aiKey(modul)}` }, signal: AbortSignal.timeout(5000) });
    ada = ((await res.json()) as { data: { id: string }[] }).data.map((m) => m.id);
  } catch {
    return undefined; // ponytail: 9router tak terjangkau = tidak bisa dicek, diloloskan
  }
  if (ada.includes(nama)) return undefined;
  const mirip = ada.filter((id) => id.toLowerCase().includes(nama.toLowerCase()) && !id.includes("[")).slice(0, 8);
  return `Model "${nama}" tidak ada di 9router, pengaturan tidak diubah.${mirip.length ? `\nMungkin maksudnya: ${mirip.join(", ")}` : ""}`;
}

export async function perintahSetel(arg: string): Promise<string> {
  const a = arg.trim().toLowerCase();
  if (!a) return tampilkan();
  if (a === "bantuan") return PANDUAN;
  if (a === "batal") {
    const isi = getKv("setel:sebelum");
    if (!isi) return "Tidak ada perubahan untuk dikembalikan.";
    const s = JSON.parse(isi) as { kunci: string; nilai: string | null; teks: string };
    simpan(s.kunci, s.nilai);
    hapusKv.run("setel:sebelum");
    return `Dikembalikan: ${s.teks}.`;
  }
  const u = parseSetel(arg);
  if (typeof u === "string") return u;
  const modul = u.kunci === "AI_MODEL" ? "chat" : u.kunci.startsWith("AI_MODEL_") ? u.kunci.slice(9).toLowerCase() : undefined;
  if (modul && u.nilai && modul !== "suara" && modul !== "gambar") {
    const salah = await cekModel(modul, u.nilai);
    if (salah) return salah;
  }
  tunggu("setel", u, 10 * 60_000);
  return `Ubah pengaturan: ${u.teks}?\nBalas "ya" untuk menyimpan atau "tidak" untuk batal.`;
}

daftarKonfirmasi("setel", {
  async ya(data) {
    const u = data as Usulan;
    if (!BOLEH.test(u.kunci) && u.kunci !== "radar") return "Pengaturan itu tidak boleh diubah.";
    setKv("setel:sebelum", JSON.stringify({ kunci: u.kunci, nilai: getKv(`setel:${u.kunci}`) ?? null, teks: `sebelum "${u.teks}"` }));
    simpan(u.kunci, u.nilai);
    return `Disimpan: ${u.teks}. Berlaku mulai pesan/putaran berikutnya. /setel batal untuk mengembalikan.`;
  },
  tidak: () => "Oke, pengaturan tidak diubah.",
});
