import { batasToken, MODUL } from "./config.ts";
import { getKv, setKv } from "./db.ts";
import { daftarRute, kirimJson, tokenCocok } from "./server.ts";
import { daftarStatus, lapor, type Keadaan } from "./status.ts";
import { dataToken } from "./token.ts";

const BOROS = 0.8;
const JATAH_GEMINI_BAWAAN = 1_000_000;

export type Ruang = "pribadi" | "radar" | "tk";

export type SnapshotBot = {
  nama: string;
  ruang: Ruang;
  keadaan: Keadaan;
  aktivitas: string;
  dilaporkanMs: number;
  tokenHariIni: number;
  batas: number;
  boros: boolean;
};

export type Snapshot = {
  waktuMs: number;
  bot: SnapshotBot[];
  token: {
    tersedia: boolean;
    hariIni: number;
    perBot: Record<string, number>;
    perModel: Record<string, number>;
    harian: { tanggal: string; token: number }[];
    jatahGemini: { batas: number; terpakai: number; sisa: number };
  };
  tk: { antrean: number | null };
};

export function ruangBot(nama: string): Ruang {
  if (nama === "radar" || nama === "loker") return "radar";
  if (nama === "tk" || nama.startsWith("tk-")) return "tk";
  return "pribadi";
}

export function snapshot(): Snapshot {
  const t = dataToken();
  const perBot: Record<string, number> = {};
  const perModel: Record<string, number> = {};
  for (const r of t?.hariIni ?? []) {
    perBot[r.modul] = (perBot[r.modul] ?? 0) + r.token;
    perModel[r.model] = (perModel[r.model] ?? 0) + r.token;
  }
  const hariIni = Object.values(perBot).reduce((a, b) => a + b, 0);
  const gemini = Object.entries(perModel)
    .filter(([m]) => /gemini/i.test(m))
    .reduce((a, [, v]) => a + v, 0);
  const jatah = Number(process.env.JATAH_GEMINI_HARIAN || JATAH_GEMINI_BAWAAN);

  const status = new Map(daftarStatus().map((s) => [s.nama, s]));
  const nama = [...new Set([...MODUL, ...status.keys()])].sort();
  const bot = nama.map((n): SnapshotBot => {
    const s = status.get(n);
    const token = perBot[n] ?? 0;
    const batas = MODUL.includes(n) ? batasToken(n) : 0;
    return {
      nama: n,
      ruang: ruangBot(n),
      keadaan: s?.keadaan ?? "mati",
      aktivitas: s?.aktivitas ?? "",
      dilaporkanMs: s?.dilaporkanMs ?? 0,
      tokenHariIni: token,
      batas,
      boros: batas > 0 && token >= batas * BOROS,
    };
  });

  const antrean = getKv("tk_antrean");
  return {
    waktuMs: Date.now(),
    bot,
    token: {
      tersedia: Boolean(t),
      hariIni,
      perBot,
      perModel,
      harian: t?.harian ?? [],
      jatahGemini: { batas: jatah, terpakai: gemini, sisa: Math.max(0, jatah - gemini) },
    },
    tk: { antrean: antrean === undefined ? null : Number(antrean) },
  };
}

daftarRute("GET /api/snapshot", (_req, res) => kirimJson(res, 200, snapshot()));

daftarRute("GET /api/events", (req, res) => {
  res.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-store",
    connection: "keep-alive",
    "x-accel-buffering": "no",
  });
  let terakhir = "";
  const kirim = () => {
    const isi = JSON.stringify({ ...snapshot(), waktuMs: 0 });
    if (isi === terakhir) return void res.write(": ping\n\n");
    terakhir = isi;
    res.write(`data: ${JSON.stringify(snapshot())}\n\n`);
  };
  kirim();
  const t = setInterval(kirim, 5_000);
  req.on("close", () => clearInterval(t));
});

const KEADAAN_LAPOR = new Set(["kerja", "nganggur", "error"]);

daftarRute("POST /api/lapor", (req, res, body) => {
  if (!tokenCocok(req, process.env.LAPOR_TOKEN)) return kirimJson(res, 401, { error: "token salah" });
  let d: Record<string, unknown>;
  try {
    d = JSON.parse(body) as Record<string, unknown>;
  } catch {
    return kirimJson(res, 400, { error: "json rusak" });
  }
  const nama = typeof d.nama === "string" ? d.nama : "";
  if (!/^tk(-[a-z0-9]{1,20})?$/.test(nama) || !KEADAAN_LAPOR.has(String(d.keadaan))) {
    return kirimJson(res, 400, { error: "nama harus tk atau tk-<huruf/angka>, keadaan kerja|nganggur|error" });
  }
  const aktivitas = typeof d.aktivitas === "string" ? d.aktivitas.slice(0, 40) : "";
  lapor(nama, d.keadaan as "kerja" | "nganggur" | "error", aktivitas);
  if (typeof d.antrean === "number" && Number.isInteger(d.antrean) && d.antrean >= 0) setKv("tk_antrean", String(d.antrean));
  kirimJson(res, 200, { ok: true });
});
