import { batasToken } from "./config.ts";
import { db } from "./db.ts";
import { awalHari, geserHari, tanggalWIB } from "./waktu.ts";

// Pemakaian dicatat bot sendiri dari field `usage` tiap jawaban AI (lihat ai.ts), jadi tetap terpisah per modul
// walau semua modul memakai API key 9router yang sama.
type Baris = { modul: string; model: string; token: number; n: number };

const q = {
  catat: db.prepare("INSERT INTO token_pakai (waktu, modul, model, token) VALUES (?, ?, ?, ?)"),
  sejak: db.prepare(
    "SELECT modul, model, SUM(token) AS token, COUNT(*) AS n FROM token_pakai WHERE waktu >= ? GROUP BY modul, model",
  ),
  harian: db.prepare(
    "SELECT date(waktu, '+7 hours') AS tanggal, SUM(token) AS token FROM token_pakai WHERE waktu >= ? GROUP BY 1",
  ),
};

export function catatToken(modul: string, model: string, token: number): void {
  q.catat.run(new Date().toISOString(), modul, model, Math.max(0, Math.round(token)));
}

function awalHariWIB(hariMundur: number): string {
  return new Date(awalHari(geserHari(tanggalWIB(), -hariMundur))).toISOString();
}

function pemakaian(sejak: string): Baris[] {
  return q.sejak.all(sejak).map((r) => ({
    modul: String(r.modul),
    model: String(r.model),
    token: Number(r.token),
    n: Number(r.n),
  }));
}

export function tokenHariIni(modul: string): number {
  return pemakaian(awalHariWIB(0))
    .filter((r) => r.modul === modul)
    .reduce((s, r) => s + r.token, 0);
}

const angka = (n: number) => n.toLocaleString("id-ID");

function jumlahPer(rows: Baris[], kunci: "modul" | "model"): Map<string, { token: number; n: number }> {
  const hasil = new Map<string, { token: number; n: number }>();
  for (const r of rows) {
    const lama = hasil.get(r[kunci]) ?? { token: 0, n: 0 };
    hasil.set(r[kunci], { token: lama.token + r.token, n: lama.n + r.n });
  }
  return new Map([...hasil].sort((a, b) => b[1].token - a[1].token));
}

function bagian(judul: string, rows: Baris[], denganBatas: boolean): string[] {
  const total = rows.reduce((s, r) => s + r.token, 0);
  const perModul = [...jumlahPer(rows, "modul")].map(([m, v]) => {
    const batas = batasToken(m);
    const persen = denganBatas && batas > 0 ? ` / ${angka(batas)} (${Math.round((v.token / batas) * 100)}%)` : "";
    return `  ${m}: ${angka(v.token)}${persen}`;
  });
  const perModel = [...jumlahPer(rows, "model")].map(([m, v]) => `  ${m}: ${angka(v.token)} (${v.n} panggilan)`);
  return [`${judul}: ${angka(total)} token`, "Per modul:", ...perModul, "Per model:", ...perModel];
}

export function teksToken(): string {
  const hariIni = pemakaian(awalHariWIB(0));
  if (hariIni.length === 0 && pemakaian(awalHariWIB(6)).length === 0) return "Belum ada pemakaian token dalam 7 hari.";
  return [...bagian("Hari ini", hariIni, true), "", ...bagian("7 hari", pemakaian(awalHariWIB(6)), false)].join("\n");
}

export type DataToken = {
  hariIni: { modul: string; model: string; token: number; n: number }[];
  harian: { tanggal: string; token: number }[];
};

export function dataToken(): DataToken {
  const per = new Map(q.harian.all(awalHariWIB(6)).map((r) => [String(r.tanggal), Number(r.token)]));
  const harian = Array.from({ length: 7 }, (_, i) => {
    const tanggal = geserHari(tanggalWIB(), i - 6);
    return { tanggal, token: per.get(tanggal) ?? 0 };
  });
  return { hariIni: pemakaian(awalHariWIB(0)), harian };
}
