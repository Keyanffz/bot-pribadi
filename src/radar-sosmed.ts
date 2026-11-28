// Pencarian X dan Threads lewat Chromium headless memakai sesi login pemilik (scripts/sosmed-login.ts).
// ponytail: selector DOM X/Threads bisa berubah sewaktu-waktu; kalau hasil tiba-tiba 0, cek selector di AMBIL_*.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium, type Page } from "playwright-core";
import { config } from "./config.ts";

export type Mentah = { href: string; waktu: string; teks: string };
export type ItemSosmed = { url: string; judul: string; sumber: string; cuplikan: string };
type Platform = "X" | "Threads";

class SesiHabis extends Error {}

// Bot cuma butuh teks postingan; gambar, video, dan font tidak dimuat supaya hemat RAM dan bandwidth.
const TIDAK_DIMUAT = new Set(["image", "media", "font"]);

export const pathSesi = () => process.env.SOSMED_SESI || join(dirname(config.dbPath), "sosmed-sesi.json");

// Dijalankan di halaman (string, supaya tidak butuh tipe DOM di tsconfig).
// X (dicek 2026-11-28) tidak lagi memakai data-testid="tweet" maupun <time>; waktu dihitung dari ID status di keItem.
const AMBIL_X = `[...document.querySelectorAll("article")].map((el) => ({
  href: el.querySelector('a[href*="/status/"]')?.href ?? "",
  waktu: "",
  teks: el.querySelector('[data-testid="tweetText"]')?.innerText || el.innerText || "",
}))`;
const AMBIL_THREADS = `[...document.querySelectorAll('div[data-pressable-container="true"]')].map((el) => {
  const t = el.querySelector('a[href*="/post/"] time');
  return { href: t?.closest("a")?.href ?? "", waktu: t?.getAttribute("datetime") ?? "", teks: el.innerText ?? "" };
})`;

// ID status X (snowflake) menyimpan waktu pembuatan: 22 bit ke atas = ms sejak epoch Twitter.
export const waktuStatusX = (id: string) => Number((BigInt(id) >> 22n) + 1288834974657n);

export function keItem(mentah: Mentah[], platform: Platform, sejakMs: number): ItemSosmed[] {
  const lihat = new Set<string>();
  return mentah.flatMap((m) => {
    const idX = /\/status\/(\d+)/.exec(m.href)?.[1];
    const ms = m.waktu ? Date.parse(m.waktu) : idX ? waktuStatusX(idX) : Number.NaN;
    let url: URL;
    try {
      url = new URL(m.href);
    } catch {
      return [];
    }
    // X: /user/status/ID, Threads: /@user/post/ID. Buang /photo/1, /analytics, query, dll.
    const bagian = url.pathname.split("/").filter(Boolean).slice(0, 3);
    // Buang kepala postingan: nama tampilan, @handle/username, dan waktu ("5j", "11 jam", "27 Nov").
    // ponytail: baris isi yang persis mirip waktu ("10 tips") tepat sesudah kepala ikut terbuang.
    const nama = (bagian[0] ?? "").replace(/^@/, "").toLowerCase();
    const baris = m.teks.split("\n").map((l) => l.trim()).filter(Boolean);
    let i = baris.slice(0, 3).findIndex((l) => l.toLowerCase() === nama || l.toLowerCase() === `@${nama}`) + 1;
    while (i < baris.length && /^(·|\d+\s?[a-zA-Z]{1,6}|\d{1,2} \w{3}( \d{4})?)$/.test(baris[i] ?? "")) i++;
    const teks = baris.slice(i).join(" ").replace(/\s+/g, " ").trim();
    const bersih = `${url.origin}/${bagian.join("/")}`;
    if (bagian.length < 3 || !teks || !Number.isFinite(ms) || ms < sejakMs || lihat.has(bersih)) return [];
    lihat.add(bersih);
    const penulis = bagian[0]?.replace(/^@?/, "@") ?? "";
    return [{ url: bersih, judul: teks.slice(0, 200), sumber: `${penulis} (${platform})`, cuplikan: teks.slice(0, 300) }];
  });
}

async function cari(page: Page, platform: Platform, kueri: string): Promise<Mentah[]> {
  const url =
    platform === "X"
      ? `https://x.com/search?${new URLSearchParams({ q: kueri, src: "typed_query", f: "live" })}`
      : `https://www.threads.com/search?${new URLSearchParams({ q: kueri, serp_type: "default", filter: "recent" })}`;
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
  const pos = platform === "X" ? 'article a[href*="/status/"]' : 'a[href*="/post/"] time';
  // Tidak ada hasil juga berakhir di sini, jadi timeout bukan error.
  await page.waitForSelector(pos, { timeout: 20_000 }).catch(() => {});
  if (/\/login|\/i\/flow\//.test(page.url())) throw new SesiHabis(`${platform} (sesi habis, login ulang)`);
  const mentah = (await page.evaluate(platform === "X" ? AMBIL_X : AMBIL_THREADS)) as Mentah[];
  // Hasil kosong tanpa error (mis. X menolak IP VPS) sebelumnya tidak kelihatan di log sama sekali.
  if (mentah.length === 0) {
    const isi = String(await page.evaluate("document.body?.innerText ?? ''")).replace(/\s+/g, " ").slice(0, 200);
    console.log(`radar ${platform} "${kueri}": 0 postingan di ${page.url()} | ${isi}`);
  }
  return mentah;
}

export async function dariSosmed(
  kueri: { x: string[]; threads: string[] },
  jedaMs: number,
  sejakMs: number,
): Promise<{ hasil: ItemSosmed[]; gagal: string[] }> {
  const path = pathSesi();
  if (!existsSync(path)) return { hasil: [], gagal: [] };
  const cookie = (JSON.parse(readFileSync(path, "utf8")) as { cookies: { name: string; domain: string }[] }).cookies;
  const login = (nama: string, domain: string) => cookie.some((c) => c.name === nama && c.domain.endsWith(domain));
  const platform: [Platform, string[]][] = [];
  if (kueri.x.length && login("auth_token", "x.com")) platform.push(["X", kueri.x]);
  if (kueri.threads.length && login("sessionid", "threads.com")) platform.push(["Threads", kueri.threads]);
  if (platform.length === 0) return { hasil: [], gagal: [] };

  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || "/usr/bin/chromium-headless-shell" });
  try {
    // X membalas 403 ke User-Agent "HeadlessChrome" (keputusan Key 2026-11-28, risiko akun ditanggung sendiri).
    const versi = browser.version().split(".")[0];
    const userAgent = `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${versi}.0.0.0 Safari/537.36`;
    const ctx = await browser.newContext({ storageState: path, locale: "id-ID", timezoneId: "Asia/Jakarta", userAgent });
    await ctx.route("**/*", (r) => (TIDAK_DIMUAT.has(r.request().resourceType()) ? r.abort() : r.continue()));
    const hasil: ItemSosmed[] = [];
    const gagal: string[] = [];
    await Promise.all(
      platform.map(async ([nama, daftar]) => {
        const page = await ctx.newPage();
        try {
          for (const k of daftar) {
            try {
              const mentah = await cari(page, nama, k);
              const item = keItem(mentah, nama, sejakMs).slice(0, 20);
              if (mentah.length && !item.length) console.log(`radar ${nama} "${k}": ${mentah.length} postingan, semua dibuang (link/waktu/isi kosong atau lama)`);
              hasil.push(...item);
            } catch (err) {
              if (err instanceof SesiHabis) throw err;
              console.error(`radar ${nama} "${k}":`, err);
            }
            await sleep(jedaMs);
          }
        } catch (err) {
          console.error(`radar ${nama}:`, err);
          gagal.push(err instanceof SesiHabis ? err.message : nama);
        } finally {
          await page.close();
        }
      }),
    );
    for (const [nama] of platform) console.log(`radar ${nama}: ${hasil.filter((h) => h.sumber.endsWith(`(${nama})`)).length} item`);
    // Cookie yang diperbarui situs ikut disimpan, supaya sesi tidak cepat kedaluwarsa.
    await ctx.storageState({ path });
    return { hasil, gagal };
  } finally {
    await browser.close();
  }
}
