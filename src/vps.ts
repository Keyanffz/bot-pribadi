import { readFile, statfs } from "node:fs/promises";
import { freemem, loadavg, totalmem, uptime } from "node:os";
import { getKv, setKv } from "./db.ts";
import { daftarTugas } from "./penjadwal.ts";

const JAM_MS = 3600_000;
// Satu jam lebih dari 24, supaya selalu tersisa satu sampel pembanding yang umurnya sekitar 24 jam.
const SIMPAN_MS = 25 * JAM_MS;
const KUNCI = "vps:trafik";

const SITUS: [url: string, kodeHidup: number][] = [
  ["https://tarbiyathulathfal8.cloud", 200],
  ["https://api.tarbiyathulathfal8.cloud/api/v1/health", 200],
  ["https://9router.keynaffz.my.id", 401],
  ["https://tgopremium.my.id", 200],
  ["https://tgi.my.id", 200],
];

export type Trafik = { masuk: number; keluar: number };
export type Sampel = Trafik & { t: number };

export function parseNetDev(isi: string): Trafik {
  const total = { masuk: 0, keluar: 0 };
  let jumlah = 0;
  for (const baris of isi.split("\n")) {
    const [nama = "", data] = baris.split(":");
    if (data === undefined || /^(lo$|docker|br-|veth|virbr)/.test(nama.trim())) continue;
    const kolom = data.trim().split(/\s+/).map(Number);
    const masuk = kolom[0];
    const keluar = kolom[8];
    if (!Number.isFinite(masuk) || !Number.isFinite(keluar)) continue;
    total.masuk += masuk!;
    total.keluar += keluar!;
    jumlah++;
  }
  // Tanpa ini, gagal baca tersimpan sebagai counter 0 dan sampel berikutnya terhitung seperti habis reboot.
  if (!jumlah) throw new Error("tidak ada antarmuka jaringan di /proc/net/dev");
  return total;
}

export function pangkas(sampel: Sampel[], now: number): Sampel[] {
  return sampel.filter((s) => s.t >= now - SIMPAN_MS && s.t <= now);
}

export function trafik24Jam(sampel: Sampel[], kini: Sampel): (Trafik & { jam: number }) | undefined {
  const deret = pangkas(sampel, kini.t);
  const awal = deret[0];
  if (!awal) return undefined;
  const hasil = { masuk: 0, keluar: 0, jam: Math.min(24, Math.floor((kini.t - awal.t) / JAM_MS)) };
  let lalu = awal;
  for (const s of [...deret.slice(1), kini]) {
    // Counter mengecil berarti server reboot: hitung dari nol.
    hasil.masuk += s.masuk >= lalu.masuk ? s.masuk - lalu.masuk : s.masuk;
    hasil.keluar += s.keluar >= lalu.keluar ? s.keluar - lalu.keluar : s.keluar;
    lalu = s;
  }
  return hasil;
}

function bacaSampel(): Sampel[] {
  try {
    const data: unknown = JSON.parse(getKv(KUNCI) ?? "[]");
    return Array.isArray(data) ? (data as Sampel[]) : [];
  } catch {
    return [];
  }
}

const bacaTrafik = async () => parseNetDev(await readFile("/proc/net/dev", "utf8"));

daftarTugas({
  nama: "vps-trafik",
  modul: "vps",
  periode: (now) => String(Math.floor(now / JAM_MS)),
  async jalan() {
    // Gagal baca tidak dilempar: "vps" bukan modul bot, jadi jangan sampai muncul di /status.
    try {
      const kini = { t: Date.now(), ...(await bacaTrafik()) };
      setKv(KUNCI, JSON.stringify([...pangkas(bacaSampel(), kini.t), kini]));
    } catch (err) {
      console.error("sampel trafik:", err);
    }
  },
});

const angka = (n: number, desimal = 1) => n.toLocaleString("id-ID", { maximumFractionDigits: desimal });

function ukuran(byte: number): string {
  const satuan = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(satuan.length - 1, Math.floor(Math.log2(Math.max(1, byte)) / 10));
  return `${angka(byte / 1024 ** i)} ${satuan[i]}`;
}

const pakai = (terpakai: number, total: number) => `${ukuran(terpakai)} / ${ukuran(total)} (${Math.round((terpakai / total) * 100)}%)`;

function lama(detik: number): string {
  const menit = Math.floor(detik / 60);
  return `${Math.floor(menit / 1440)} hari ${Math.floor(menit / 60) % 24} jam ${menit % 60} menit`;
}

const arus = (t: Trafik) => `masuk ${ukuran(t.masuk)}, keluar ${ukuran(t.keluar)}`;

async function aman(label: string, fn: () => string | Promise<string>): Promise<string> {
  try {
    return `${label}: ${await fn()}`;
  } catch (err) {
    console.error(`/server ${label}:`, err);
    return `${label}: gagal dibaca`;
  }
}

async function cekSitus(url: string, kodeHidup: number): Promise<string> {
  const nama = url.replace("https://", "");
  try {
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(10_000) });
    await res.body?.cancel().catch(() => {});
    const hidup = res.status === kodeHidup;
    return `${hidup ? "🟢" : "🔴"} ${nama}: ${hidup ? "hidup" : "mati"} (${res.status})`;
  } catch (err) {
    const sebab = err instanceof Error && err.name === "TimeoutError" ? "timeout" : "tidak bisa dihubungi";
    return `🔴 ${nama}: mati (${sebab})`;
  }
}

async function barisTrafik(): Promise<string[]> {
  let kini: Sampel;
  try {
    kini = { t: Date.now(), ...(await bacaTrafik()) };
  } catch (err) {
    console.error("/server trafik:", err);
    return ["Trafik: gagal dibaca"];
  }
  return [
    `Sejak boot: ${arus(kini)}`,
    await aman("24 jam terakhir", () => {
      const t = trafik24Jam(bacaSampel(), kini);
      if (!t) return "belum ada data";
      if (t.jam >= 24) return arus(t);
      return `${arus(t)} (data baru ${t.jam < 1 ? "kurang dari 1" : t.jam} jam)`;
    }),
  ];
}

export async function teksServer(): Promise<string> {
  const [mesin, trafik, situs] = await Promise.all([
    Promise.all([
      aman("Uptime", () => lama(uptime())),
      aman("Load", () => loadavg().map((n) => angka(n, 2)).join(" · ")),
      aman("RAM", () => pakai(totalmem() - freemem(), totalmem())),
      aman("Disk /", async () => {
        const d = await statfs("/");
        return pakai((d.blocks - d.bfree) * d.bsize, d.blocks * d.bsize);
      }),
    ]),
    barisTrafik(),
    Promise.all(SITUS.map(([url, kode]) => cekSitus(url, kode))),
  ]);
  return ["🖥️ Server", ...mesin, "", "📶 Trafik", ...trafik, "", "🌐 Situs", ...situs].join("\n");
}
