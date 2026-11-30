import { completeJson } from "./ai.ts";
import { db } from "./db.ts";
import { KATEGORI_KELUAR, KATEGORI_MASUK, mungkinUang, parseUang, type Transaksi } from "./parse-uang.ts";

const BIAYA_OJOL = ["bensin", "motor"];

const insert = db.prepare(
  "INSERT INTO transaksi (jenis, jumlah, kategori, keterangan, sumber) VALUES (?, ?, ?, ?, ?)",
);
const terakhir = db.prepare("SELECT id, jenis, jumlah, kategori, keterangan FROM transaksi ORDER BY id DESC LIMIT 1");
const hapus = db.prepare("DELETE FROM transaksi WHERE id = ?");
const ringkasan = db.prepare(`
  SELECT jenis, kategori, SUM(jumlah) AS total, COUNT(*) AS n
  FROM transaksi
  WHERE date(created_at, '+7 hours') >= ?
  GROUP BY jenis, kategori
  ORDER BY jenis, total DESC
`);
const awalPeriode = db.prepare(`
  SELECT
    date(datetime('now', '+7 hours'), '-6 days', 'weekday 1') AS minggu,
    date(datetime('now', '+7 hours'), 'start of month') AS bulan
`);

const rupiah = (n: number) => `Rp${n.toLocaleString("id-ID")}`;

function teksTransaksi(t: Transaksi): string {
  return `${t.jenis === "masuk" ? "pemasukan" : "pengeluaran"} ${rupiah(t.jumlah)}, ${t.kategori} (${t.keterangan})`;
}

const PROMPT_AI = `Kamu mengurai catatan keuangan berbahasa Indonesia. Balas HANYA JSON tanpa teks lain.
Pesan bisa berisi satu atau beberapa catatan pemasukan/pengeluaran (sering dari pesan suara, angka ditulis dengan kata):
{"transaksi":[{"jenis":"masuk"|"keluar","jumlah":<rupiah, bilangan bulat>,"kategori":"<kategori>","keterangan":"<2-5 kata>"}, ...]}
Kategori masuk: ${Object.keys(KATEGORI_MASUK).join(", ")}. Kategori keluar: ${Object.keys(KATEGORI_KELUAR).join(", ")}, lainnya.
Masukkan hanya transaksi yang sudah terjadi dan jumlahnya jelas. Abaikan nominal untuk harga pembanding, perkiraan, rencana, atau syarat dalam permintaan lain. Kalau bukan catatan keuangan atau tidak ada jumlah yang jelas: {"transaksi":[]}`;

function validasi(data: unknown): Transaksi | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const { jenis, jumlah, kategori, keterangan } = data as Record<string, unknown>;
  if (jenis !== "masuk" && jenis !== "keluar") return undefined;
  if (typeof jumlah !== "number" || !Number.isInteger(jumlah) || jumlah <= 0) return undefined;
  if (typeof keterangan !== "string" || !keterangan.trim()) return undefined;
  const daftar = Object.keys(jenis === "masuk" ? KATEGORI_MASUK : KATEGORI_KELUAR);
  const kat = typeof kategori === "string" && daftar.includes(kategori) ? kategori : "lainnya";
  return { jenis, jumlah, kategori: kat, keterangan: keterangan.trim().slice(0, 80) };
}

async function uraiDenganAI(teks: string): Promise<Transaksi[]> {
  const data = await completeJson(
    "keuangan",
    [
      { role: "system", content: PROMPT_AI },
      { role: "user", content: teks },
    ],
    "mengurai catatan",
  );
  return bacaDaftar(data);
}

// Jawaban AI {"transaksi":[...]} -> transaksi yang valid saja.
export function bacaDaftar(data: unknown): Transaksi[] {
  const daftar = (data as { transaksi?: unknown } | undefined)?.transaksi;
  // ponytail: maks 10 per pesan, cukup untuk curhat pengeluaran sehari.
  return Array.isArray(daftar) ? daftar.slice(0, 10).map(validasi).filter((t) => t !== undefined) : [];
}

export async function catat(teks: string, lewatChat = false): Promise<string | undefined> {
  const t = lewatChat ? undefined : parseUang(teks);
  const daftar = t ? [t] : lewatChat || mungkinUang(teks) ? await uraiDenganAI(teks) : [];
  if (daftar.length === 0) return undefined;
  for (const x of daftar) insert.run(x.jenis, x.jumlah, x.kategori, x.keterangan, t ? "parser" : "ai");
  if (daftar.length === 1) return `Dicatat: ${teksTransaksi(daftar[0]!)}.\n/batal untuk menghapus.`;
  return `Dicatat ${daftar.length} transaksi:\n${daftar.map((x) => `• ${teksTransaksi(x)}`).join("\n")}\n/batal menghapus satu per satu dari yang terakhir.`;
}

export function batal(): string {
  const row = terakhir.get();
  if (!row) return "Belum ada catatan.";
  hapus.run(row.id ?? null);
  return `Dihapus: ${teksTransaksi({
    jenis: row.jenis === "masuk" ? "masuk" : "keluar",
    jumlah: Number(row.jumlah),
    kategori: String(row.kategori),
    keterangan: String(row.keterangan),
  })}.`;
}

export function rekap(periode: "minggu" | "bulan"): string {
  const awal = String(awalPeriode.get()?.[periode]);
  const rows = ringkasan.all(awal).map((r) => ({
    jenis: String(r.jenis),
    kategori: String(r.kategori),
    total: Number(r.total),
    n: Number(r.n),
  }));
  const judul = `Rekap ${periode === "minggu" ? "minggu ini" : "bulan ini"} (sejak ${awal})`;
  if (rows.length === 0) return `${judul}\nBelum ada catatan.`;

  const jumlahkan = (f: (r: (typeof rows)[number]) => boolean) => rows.filter(f).reduce((s, r) => s + r.total, 0);
  const masuk = jumlahkan((r) => r.jenis === "masuk");
  const keluar = jumlahkan((r) => r.jenis === "keluar");
  const ojolKotor = jumlahkan((r) => r.jenis === "masuk" && r.kategori === "ojol");
  const ojolBiaya = jumlahkan((r) => r.jenis === "keluar" && BIAYA_OJOL.includes(r.kategori));
  const baris = (jenis: string) =>
    rows.filter((r) => r.jenis === jenis).map((r) => `  ${r.kategori}: ${rupiah(r.total)} (${r.n}x)`);

  return [
    judul,
    "",
    `Pemasukan ${rupiah(masuk)}`,
    ...baris("masuk"),
    `Pengeluaran ${rupiah(keluar)}`,
    ...baris("keluar"),
    `Selisih ${masuk - keluar < 0 ? "-" : ""}${rupiah(Math.abs(masuk - keluar))}`,
    "",
    "Ngojol",
    `  kotor ${rupiah(ojolKotor)}`,
    `  biaya (${BIAYA_OJOL.join(", ")}) ${rupiah(ojolBiaya)}`,
    `  bersih ${ojolKotor - ojolBiaya < 0 ? "-" : ""}${rupiah(Math.abs(ojolKotor - ojolBiaya))}`,
  ].join("\n");
}
