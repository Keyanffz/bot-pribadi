import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { batasToken, config, MODUL } from "./config.ts";
import { awalHari, geserHari, tanggalWIB } from "./waktu.ts";

type Baris = { modul: string; model: string; token: number; n: number };

let routerDb: DatabaseSync | undefined;

function buka(): DatabaseSync | undefined {
  if (!routerDb && existsSync(config.nineRouterDb)) {
    routerDb = new DatabaseSync(config.nineRouterDb, { readOnly: true });
  }
  return routerDb;
}

function kunciModul(): Map<string, string> {
  const peta = new Map<string, string>();
  for (const modul of MODUL) {
    const kunci = process.env[`AI_KEY_${modul.toUpperCase()}`];
    if (kunci) peta.set(kunci, modul);
  }
  return peta;
}

function awalHariWIB(hariMundur: number): string {
  return new Date(awalHari(geserHari(tanggalWIB(), -hariMundur))).toISOString();
}

function pemakaian(sejak: string): Baris[] | undefined {
  const rdb = buka();
  if (!rdb) return undefined;
  const kunci = kunciModul();
  if (kunci.size === 0) return [];
  const tanda = [...kunci.keys()].map(() => "?").join(", ");
  return rdb
    .prepare(`
      SELECT apiKey, model, SUM(promptTokens + completionTokens) AS token, COUNT(*) AS n
      FROM usageHistory
      WHERE timestamp >= ? AND apiKey IN (${tanda})
      GROUP BY apiKey, model
    `)
    .all(sejak, ...kunci.keys())
    .map((r) => ({
      modul: kunci.get(String(r.apiKey)) ?? "?",
      model: String(r.model),
      token: Number(r.token),
      n: Number(r.n),
    }));
}

export function tokenHariIni(modul: string): number | undefined {
  return pemakaian(awalHariWIB(0))
    ?.filter((r) => r.modul === modul)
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
  const tujuhHari = pemakaian(awalHariWIB(6));
  if (!hariIni || !tujuhHari) return `Data 9router tidak ditemukan di ${config.nineRouterDb}.`;
  return [...bagian("Hari ini", hariIni, true), "", ...bagian("7 hari", tujuhHari, false)].join("\n");
}

export type DataToken = {
  hariIni: { modul: string; model: string; token: number; n: number }[];
  harian: { tanggal: string; token: number }[];
};

export function dataToken(): DataToken | undefined {
  const hariIni = pemakaian(awalHariWIB(0));
  const rdb = buka();
  if (!hariIni || !rdb) return undefined;
  const kunci = [...kunciModul().keys()];
  const per = new Map<string, number>();
  if (kunci.length) {
    const rows = rdb
      .prepare(`
        SELECT date(timestamp, '+7 hours') AS tanggal, SUM(promptTokens + completionTokens) AS token
        FROM usageHistory
        WHERE timestamp >= ? AND apiKey IN (${kunci.map(() => "?").join(", ")})
        GROUP BY 1
      `)
      .all(awalHariWIB(6), ...kunci);
    for (const r of rows) per.set(String(r.tanggal), Number(r.token));
  }
  const harian = Array.from({ length: 7 }, (_, i) => {
    const tanggal = geserHari(tanggalWIB(), i - 6);
    return { tanggal, token: per.get(tanggal) ?? 0 };
  });
  return { hariIni, harian };
}
