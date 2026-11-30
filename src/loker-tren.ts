import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

export type Peringkat = { judul: string; peringkat: { nama: string; jumlah: number }[] };

const jalankan = promisify(execFile);
const xml = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export async function grafikTren(judul: string, sumber: string, grup: Peringkat[]): Promise<Buffer> {
  const maks = Math.max(1, ...grup.flatMap((g) => g.peringkat.map((x) => x.jumlah)));
  let y = 115;
  const bagian = grup.map(({ judul, peringkat }) => {
    const kepala = `<text x="30" y="${y}" font-size="24" font-weight="bold">${xml(judul)}</text>`;
    y += 30;
    const isi = peringkat.map(({ nama, jumlah }) => {
      const label = Array.from(nama);
      const lebar = 292 * jumlah / maks;
      const row = `<text x="30" y="${y}" font-size="18">${xml(label.length > 24 ? label.slice(0, 23).join("") + "…" : nama)}</text>
        <rect x="285" y="${y - 14}" width="292" height="16" rx="3" fill="#e4ecea"/>
        <rect x="285" y="${y - 14}" width="${lebar}" height="16" rx="3" fill="#147d72"/>
        <text x="670" y="${y}" font-size="18" text-anchor="end">${jumlah.toLocaleString("id-ID")}</text>`;
      y += 32;
      return row;
    }).join("");
    const kosong = `<text x="30" y="${y}" font-size="18">Belum ada data.</text>`;
    y += peringkat.length ? 23 : 55;
    return kepala + (isi || kosong);
  }).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="700" height="${y - 20}">
    <rect width="100%" height="100%" fill="#f8fbfa"/>
    <g fill="#163e3b" font-family="sans-serif">
      <text x="30" y="48" font-size="32" font-weight="bold">${xml(judul)}</text>
      <text x="30" y="77" font-size="18">${xml(sumber)}</text>
      ${bagian}
    </g>
  </svg>`;
  const dir = await mkdtemp(join(tmpdir(), "bot-tren-"));
  try {
    const path = join(dir, "tren.svg");
    await writeFile(path, svg);
    const { stdout } = await jalankan("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-i", path, "-frames:v", "1", "-threads", "1", "-f", "image2pipe", "-c:v", "png", "pipe:1",
    ], { encoding: "buffer", timeout: 5000 });
    return stdout;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
