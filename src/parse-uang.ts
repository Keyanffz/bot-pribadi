export type Jenis = "masuk" | "keluar";

export type Transaksi = {
  jenis: Jenis;
  jumlah: number;
  kategori: string;
  keterangan: string;
};

export const KATEGORI_MASUK: Record<string, string[]> = {
  ojol: ["orderan", "order", "narik", "ojol", "tip", "tips", "insentif", "bonus"],
  gaji: ["gaji", "honor", "upah"],
  lainnya: ["dapat", "dapet", "terima", "masuk", "jual", "kiriman", "transferan"],
};

export const KATEGORI_KELUAR: Record<string, string[]> = {
  bensin: ["bensin", "bbm", "pertalite", "pertamax", "solar"],
  motor: ["servis", "service", "oli", "ban", "motor", "sparepart", "parkir", "cuci"],
  makan: ["makan", "minum", "kopi", "jajan", "sarapan", "nasi", "es", "snack", "gorengan"],
  pulsa: ["pulsa", "kuota", "internet", "wifi"],
  tagihan: ["listrik", "kos", "kost", "sewa", "pdam", "cicilan"],
};

const SATUAN: Record<string, number> = { rb: 1e3, ribu: 1e3, rebu: 1e3, k: 1e3, jt: 1e6, juta: 1e6 };
const TOKEN_UANG = /^(\d+(?:[.,]\d+)*)(rb|ribu|rebu|k|jt|juta)?$/;
const RIBUAN = /^\d{1,3}(?:[.,]\d{3})+$/;
const MAKS_KATA = 8;

const PETUNJUK_UANG = /\b(rp|rb|ribu|rebu|jt|juta|perak|goceng|ceban|gocap|cepek|noceng)\b|\d\s*(k|rb|ribu|rebu|jt|juta)\b/i;

function bacaJumlah(token: string): number | undefined {
  const m = TOKEN_UANG.exec(token);
  if (!m?.[1]) return undefined;
  const [, angka, satuan] = m;
  if (satuan) {
    if ((angka.match(/[.,]/g) ?? []).length > 1) return undefined;
    return Math.round(Number(angka.replace(",", ".")) * (SATUAN[satuan] ?? 1));
  }
  if (RIBUAN.test(angka)) return Number(angka.replace(/[.,]/g, ""));
  if (/^\d+$/.test(angka) && Number(angka) >= 1000) return Number(angka);
  return undefined;
}

function cariKategori(kata: string[], daftar: Record<string, string[]>): string | undefined {
  return Object.keys(daftar).find((k) => kata.some((w) => daftar[k]?.includes(w)));
}

export function parseUang(teks: string): Transaksi | undefined {
  if (teks.includes("?")) return undefined;
  const rapi = teks
    .toLowerCase()
    .replace(/\brp\.?\s*(?=\d)/g, "")
    .replace(/(\d)\s+(rb|ribu|rebu|k|jt|juta)\b/g, "$1$2")
    .trim();
  const tokens = rapi.split(/\s+/);
  if (tokens.length < 2 || tokens.length > MAKS_KATA) return undefined;

  const jumlahPerToken = tokens.map(bacaJumlah);
  const posisi = jumlahPerToken.flatMap((j, i) => (j === undefined ? [] : [i]));
  if (posisi.length !== 1) return undefined;
  const jumlah = jumlahPerToken[posisi[0] ?? -1];
  if (!jumlah || jumlah <= 0) return undefined;

  const kata = tokens.filter((_, i) => i !== posisi[0]).map((w) => w.replace(/[^\p{L}\p{N}]/gu, ""));
  const keterangan = kata.filter(Boolean).join(" ");
  if (!keterangan) return undefined;

  const masuk = cariKategori(kata, KATEGORI_MASUK);
  if (masuk) return { jenis: "masuk", jumlah, kategori: masuk, keterangan };
  return { jenis: "keluar", jumlah, kategori: cariKategori(kata, KATEGORI_KELUAR) ?? "lainnya", keterangan };
}

export function mungkinUang(teks: string): boolean {
  return !teks.includes("?") && PETUNJUK_UANG.test(teks);
}
