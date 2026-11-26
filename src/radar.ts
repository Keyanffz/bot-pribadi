import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { completeJson } from "./ai.ts";
import { daftarBagianBrief } from "./brief.ts";
import { db, getKv, setKv } from "./db.ts";
import { kirimPemilik } from "./kirim.ts";
import { daftarTugas } from "./penjadwal.ts";
import { bandingkan, dariApi, type ModelOR } from "./radar-openrouter.ts";
import { lapor, sambil } from "./status.ts";
import { menitWIB, tanggalWIB } from "./waktu.ts";

const UA = "radar-bot/1.0";
const BATCH_AI = 25;
const SKOR_LANGSUNG = 8;
const SKOR_RINGKASAN = 5;
const HARI_MS = 86_400_000;
const KATEGORI = ["promo", "model_gratis", "rilis", "lainnya"];

type ConfigRadar = {
  openrouter: boolean;
  hackerNews: { kueri: string[]; minPoin: number };
  reddit: string[];
  rss: { nama: string; url: string }[];
  jedaMs: number;
  maksItemPerPutaran: number;
};

type Item = { url: string; judul: string; sumber: string; cuplikan?: string };

function bacaConfig(): ConfigRadar {
  const path = process.env.RADAR_CONFIG || fileURLToPath(new URL("../config/radar.json", import.meta.url));
  return JSON.parse(readFileSync(path, "utf8")) as ConfigRadar;
}

const q = {
  ada: db.prepare("SELECT 1 FROM radar_item WHERE url = ?"),
  tambah: db.prepare("INSERT OR IGNORE INTO radar_item (url, judul, sumber, ditemukan_ms) VALUES (?, ?, ?, ?)"),
  nilai: db.prepare("UPDATE radar_item SET kategori = ?, skor = ?, curiga = ?, alasan = ?, dinilai_ms = ? WHERE url = ?"),
  tandaiKirim: db.prepare("UPDATE radar_item SET dikirim_ms = ? WHERE url = ?"),
  belumDinilai: db.prepare("SELECT url, judul, sumber FROM radar_item WHERE dinilai_ms IS NULL ORDER BY ditemukan_ms DESC LIMIT ?"),
  langsung: db.prepare(
    "SELECT url, judul, kategori, skor FROM radar_item WHERE dikirim_ms IS NULL AND curiga = 0 AND skor >= ? ORDER BY skor DESC",
  ),
  ringkasan: db.prepare(
    "SELECT url, judul, kategori, skor, curiga, alasan FROM radar_item WHERE dikirim_ms IS NULL AND skor >= ? AND dinilai_ms >= ? ORDER BY curiga, skor DESC LIMIT 25",
  ),
  teratas: db.prepare(
    "SELECT url, judul, kategori, skor FROM radar_item WHERE curiga = 0 AND skor >= ? AND dinilai_ms >= ? ORDER BY skor DESC, dinilai_ms DESC LIMIT ?",
  ),
};

async function ambilJson(url: string, headers: Record<string, string> = {}): Promise<unknown> {
  const res = await fetch(url, { headers: { "user-agent": UA, ...headers }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${res.status} ${new URL(url).host}`);
  return res.json();
}

function bersihkan(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseFeed(xml: string, sumber: string, sejakMs: number): Item[] {
  const blok = xml.match(/<(item|entry)[\s>][\s\S]*?<\/\1>/g) ?? [];
  return blok.flatMap((b) => {
    const judul = bersihkan(/<title[^>]*>([\s\S]*?)<\/title>/.exec(b)?.[1] ?? "");
    const link =
      /<link[^>]*href="([^"]+)"/.exec(b)?.[1] ?? bersihkan(/<link[^>]*>([\s\S]*?)<\/link>/.exec(b)?.[1] ?? "");
    const tgl = /<(pubDate|published|updated|dc:date)>([\s\S]*?)<\/\1>/.exec(b)?.[2];
    const ms = tgl ? Date.parse(bersihkan(tgl)) : Number.NaN;
    const cuplikan = bersihkan(/<(description|summary|content)[^>]*>([\s\S]*?)<\/\1>/.exec(b)?.[2] ?? "").slice(0, 300);
    if (!judul || !/^https?:\/\//.test(link) || (Number.isFinite(ms) && ms < sejakMs)) return [];
    return [{ url: link, judul, sumber, cuplikan }];
  });
}

async function dariOpenRouter(): Promise<Item[]> {
  const baru = dariApi(await ambilJson("https://openrouter.ai/api/v1/models"));
  if (baru.length === 0) return [];
  const lamaTeks = getKv("radar_openrouter");
  setKv("radar_openrouter", JSON.stringify(baru));
  if (!lamaTeks) return [];
  const p = bandingkan(JSON.parse(lamaTeks) as ModelOR[], baru);
  const harga = (m: ModelOR) => `$${(m.prompt * 1e6).toFixed(2)}/$${(m.completion * 1e6).toFixed(2)} per 1M`;
  const sekarang = Date.now();
  for (const m of p.gratisBaru) {
    const url = `https://openrouter.ai/${m.id}`;
    q.tambah.run(url, `Model gratis baru di OpenRouter: ${m.nama}`, "OpenRouter", sekarang);
    q.nilai.run("model_gratis", 9, 0, "", sekarang, url);
  }
  for (const t of p.turunHarga) {
    const url = `https://openrouter.ai/${t.model.id}#${harga(t.model)}`;
    q.tambah.run(url, `Harga turun di OpenRouter: ${t.model.nama} (${harga(t.dari)} → ${harga(t.model)})`, "OpenRouter", sekarang);
    q.nilai.run("promo", 6, 0, "", sekarang, url);
  }
  return [];
}

async function dariHackerNews(c: ConfigRadar, sejakMs: number): Promise<Item[]> {
  const hasil: Item[] = [];
  for (const kueri of c.hackerNews.kueri) {
    const qs = new URLSearchParams({
      query: kueri,
      tags: "story",
      numericFilters: `created_at_i>${Math.floor(sejakMs / 1000)},points>=${c.hackerNews.minPoin}`,
      hitsPerPage: "20",
    });
    const data = (await ambilJson(`https://hn.algolia.com/api/v1/search_by_date?${qs}`)) as {
      hits?: { title?: string; url?: string | null; objectID: string }[];
    };
    for (const h of data.hits ?? []) {
      if (!h.title) continue;
      hasil.push({ url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`, judul: h.title, sumber: "Hacker News" });
    }
    await sleep(c.jedaMs);
  }
  return hasil;
}

async function tokenReddit(): Promise<string | undefined> {
  const id = process.env.REDDIT_CLIENT_ID;
  const rahasia = process.env.REDDIT_CLIENT_SECRET;
  if (!id || !rahasia) return undefined;
  const res = await fetch("https://www.reddit.com/api/v1/access_token", {
    method: "POST",
    headers: { authorization: `Basic ${Buffer.from(`${id}:${rahasia}`).toString("base64")}`, "user-agent": UA },
    body: new URLSearchParams({ grant_type: "client_credentials" }),
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new Error(`Reddit token ${res.status}`);
  return data.access_token;
}

async function dariReddit(c: ConfigRadar, sejakMs: number): Promise<Item[]> {
  if (c.reddit.length === 0) return [];
  const token = await tokenReddit();
  if (!token) return [];
  const hasil: Item[] = [];
  for (const sub of c.reddit) {
    const data = (await ambilJson(`https://oauth.reddit.com/r/${encodeURIComponent(sub)}/new?limit=25&raw_json=1`, {
      authorization: `Bearer ${token}`,
    })) as { data?: { children?: { data: { title: string; url: string; permalink: string; is_self: boolean; created_utc: number; selftext?: string } }[] } };
    for (const { data: p } of data.data?.children ?? []) {
      if (p.created_utc * 1000 < sejakMs) continue;
      hasil.push({
        url: p.is_self ? `https://www.reddit.com${p.permalink}` : p.url,
        judul: p.title,
        sumber: `r/${sub}`,
        cuplikan: p.selftext?.slice(0, 300),
      });
    }
    await sleep(c.jedaMs);
  }
  return hasil;
}

async function dariRss(c: ConfigRadar, sejakMs: number): Promise<Item[]> {
  const hasil: Item[] = [];
  for (const f of c.rss) {
    const res = await fetch(f.url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`${res.status} ${f.nama}`);
    hasil.push(...parseFeed(await res.text(), f.nama, sejakMs).slice(0, 20));
    await sleep(c.jedaMs);
  }
  return hasil;
}

async function nilaiDenganAI(items: { url: string; judul: string; sumber: string }[]): Promise<void> {
  const data = await completeJson(
    "radar",
    [
      {
        role: "system",
        content: `Kamu penyaring kabar untuk satu orang: mahasiswa di Indonesia yang mencari promo/diskon langganan AI (ChatGPT, Claude, Gemini, Copilot, Cursor, dll.), model AI baru yang bisa dipakai gratis (free tier, API gratis), dan rilis AI penting.
Untuk tiap item beri skor relevansi 0-10 (10 = bisa langsung dimanfaatkan gratis/murah), kategori salah satu ${JSON.stringify(KATEGORI)}, dan curiga=true kalau berbau phishing, jual/sharing akun, akun bajakan, atau melanggar ToS. alasan maksimal 12 kata.
Balas HANYA JSON array: [{"i":0,"skor":7,"kategori":"promo","curiga":false,"alasan":"..."}]`,
      },
      { role: "user", content: items.map((it, i) => `${i}. [${it.sumber}] ${it.judul} — ${it.url}`).join("\n") },
    ],
    "menyaring temuan",
  );
  const sekarang = Date.now();
  const hasil = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
  const dinilai = new Set<number>();
  for (const h of hasil) {
    const i = Number(h.i);
    const it = items[i];
    if (!it || dinilai.has(i)) continue;
    dinilai.add(i);
    const skor = Math.max(0, Math.min(10, Math.round(Number(h.skor) || 0)));
    const kategori = KATEGORI.includes(String(h.kategori)) ? String(h.kategori) : "lainnya";
    q.nilai.run(kategori, skor, h.curiga === true ? 1 : 0, String(h.alasan ?? "").slice(0, 120), sekarang, it.url);
  }
  items.forEach((it, i) => {
    if (!dinilai.has(i)) q.nilai.run("lainnya", 0, 0, "tidak dinilai AI", sekarang, it.url);
  });
}

const baris = (r: Record<string, unknown>) => `• ${String(r.judul)} [${String(r.kategori)}, ${String(r.skor)}]\n  ${String(r.url).split("#")[0]}`;

export async function putaranRadar(): Promise<string> {
  const c = bacaConfig();
  const sejak = Number(getKv("radar_terakhir_ms") ?? Date.now() - HARI_MS);
  const mulai = Date.now();
  const gagal: string[] = [];
  const kumpulan: Item[] = [];
  const sumber: [string, () => Promise<Item[]>][] = [
    ["OpenRouter", () => (c.openrouter ? dariOpenRouter() : Promise.resolve([]))],
    ["Hacker News", () => dariHackerNews(c, sejak)],
    ["Reddit", () => dariReddit(c, sejak)],
    ["RSS", () => dariRss(c, sejak)],
  ];
  for (const [nama, fn] of sumber) {
    try {
      kumpulan.push(...(await fn()));
    } catch (err) {
      console.error(`radar ${nama}:`, err);
      gagal.push(nama);
    }
  }
  for (const it of kumpulan) {
    if (!q.ada.get(it.url)) q.tambah.run(it.url, it.judul.slice(0, 300), it.sumber, mulai);
  }
  setKv("radar_terakhir_ms", String(mulai));

  const belum = q.belumDinilai.all(c.maksItemPerPutaran).map((r) => ({
    url: String(r.url),
    judul: String(r.judul),
    sumber: String(r.sumber),
  }));
  for (let i = 0; i < belum.length; i += BATCH_AI) await nilaiDenganAI(belum.slice(i, i + BATCH_AI));

  const langsung = q.langsung.all(SKOR_LANGSUNG);
  if (langsung.length) {
    await kirimPemilik(`Radar: temuan penting\n\n${langsung.map(baris).join("\n")}`);
    for (const r of langsung) q.tandaiKirim.run(Date.now(), String(r.url));
  }
  return `Radar: ${kumpulan.length} item dari sumber, ${belum.length} dinilai, ${langsung.length} dikirim langsung.${gagal.length ? ` Gagal: ${gagal.join(", ")}.` : ""}`;
}

export async function ringkasanRadar(): Promise<string | undefined> {
  const rows = q.ringkasan.all(SKOR_RINGKASAN, Date.now() - HARI_MS);
  if (rows.length === 0) return undefined;
  const aman = rows.filter((r) => Number(r.curiga) === 0);
  const curiga = rows.filter((r) => Number(r.curiga) === 1);
  const teks = [
    "Ringkasan Radar hari ini",
    "",
    ...aman.map(baris),
    ...(curiga.length ? ["", "⚠ Mencurigakan (jangan diklik sembarangan):", ...curiga.map((r) => `${baris(r)}\n  alasan: ${String(r.alasan)}`)] : []),
  ].join("\n");
  for (const r of rows) q.tandaiKirim.run(Date.now(), String(r.url));
  return teks;
}

export function teratasRadar(n: number): string | undefined {
  const rows = q.teratas.all(SKOR_RINGKASAN, Date.now() - HARI_MS, n);
  return rows.length ? rows.map(baris).join("\n") : undefined;
}

daftarBagianBrief("Radar (3 teratas, 24 jam)", async () => teratasRadar(3) ?? "  Belum ada temuan.");

daftarTugas({
  nama: "radar-putaran",
  modul: "radar",
  periode: (now) => `${tanggalWIB(now)}-${Math.floor(menitWIB(now) / 240)}`,
  async jalan() {
    const hasil = await sambil("radar", "mencari promo dan model gratis", putaranRadar);
    console.log(hasil);
  },
});

daftarTugas({
  nama: "radar-ringkasan",
  modul: "radar",
  periode: (now) => (menitWIB(now) >= 19 * 60 ? tanggalWIB(now) : undefined),
  async jalan() {
    const teks = await ringkasanRadar();
    if (teks) await kirimPemilik(teks);
    lapor("radar", "nganggur");
  },
});
