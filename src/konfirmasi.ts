import { db, getKv, setKv } from "./db.ts";

type Penangan = {
  ya: (data: unknown) => Promise<string>;
  tidak: (data: unknown) => string;
};

const penangan = new Map<string, Penangan>();
const hapusKv = db.prepare("DELETE FROM kv WHERE key = ?");

const YA = /^(ya|y|iya|yoi|oke|ok|okay|okey|sip|yes|lanjut|gas)[.!]*$/i;
const TIDAK = /^(tidak|nggak|ngga|gak|enggak|batal|no|n|jangan)[.!]*$/i;

export function daftarKonfirmasi(jenis: string, p: Penangan): void {
  penangan.set(jenis, p);
}

export function tunggu(jenis: string, data: unknown, berlakuMs: number): void {
  setKv(`pending:${jenis}`, JSON.stringify({ data, sampai: Date.now() + berlakuMs }));
  setKv("pending_terakhir", jenis);
}

export function ambil(jenis: string): unknown {
  const isi = getKv(`pending:${jenis}`);
  if (!isi) return undefined;
  const { data, sampai } = JSON.parse(isi) as { data: unknown; sampai: number };
  if (sampai < Date.now()) {
    hapus(jenis);
    return undefined;
  }
  return data;
}

export function hapus(jenis: string): void {
  hapusKv.run(`pending:${jenis}`);
}

export async function jawabKonfirmasi(teks: string): Promise<string | undefined> {
  const ya = YA.test(teks);
  if (!ya && !TIDAK.test(teks)) return undefined;
  const jenis = getKv("pending_terakhir");
  const p = jenis ? penangan.get(jenis) : undefined;
  const data = jenis ? ambil(jenis) : undefined;
  if (!jenis || !p || data === undefined) return undefined;
  hapus(jenis);
  return ya ? p.ya(data) : p.tidak(data);
}
