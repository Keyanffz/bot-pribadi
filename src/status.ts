import { db } from "./db.ts";

export type Keadaan = "kerja" | "nganggur" | "error" | "mati";

const NGANGGUR_MS = 2 * 60_000;
const MATI_MS = 30 * 60_000;

const upsert = db.prepare(`
  INSERT INTO bot_status (nama, keadaan, aktivitas, dilaporkan_ms) VALUES (?, ?, ?, ?)
  ON CONFLICT (nama) DO UPDATE SET keadaan = excluded.keadaan, aktivitas = excluded.aktivitas,
    dilaporkan_ms = excluded.dilaporkan_ms
`);
const sentuh = db.prepare(`
  INSERT INTO bot_status (nama, keadaan, aktivitas, dilaporkan_ms) VALUES (?, 'nganggur', '', ?)
  ON CONFLICT (nama) DO UPDATE SET dilaporkan_ms = excluded.dilaporkan_ms
`);
const semua = db.prepare("SELECT nama, keadaan, aktivitas, dilaporkan_ms FROM bot_status ORDER BY nama");

export function lapor(nama: string, keadaan: Exclude<Keadaan, "mati">, aktivitas = ""): void {
  upsert.run(nama, keadaan, aktivitas, Date.now());
}

export function denyut(nama: string): void {
  sentuh.run(nama, Date.now());
}

export function daftarStatus(now = Date.now()) {
  return semua.all().map((r) => {
    const umur = now - Number(r.dilaporkan_ms);
    const tersimpan = String(r.keadaan) as Exclude<Keadaan, "mati">;
    const keadaan: Keadaan = umur > MATI_MS ? "mati" : umur > NGANGGUR_MS ? "nganggur" : tersimpan;
    return {
      nama: String(r.nama),
      keadaan,
      aktivitas: keadaan === tersimpan ? String(r.aktivitas) : "",
      dilaporkanMs: Number(r.dilaporkan_ms),
    };
  });
}

const IKON: Record<Keadaan, string> = { kerja: "🟢", nganggur: "⚪", error: "🔴", mati: "⚫" };

export function teksStatus(): string {
  const rows = daftarStatus();
  if (rows.length === 0) return "Belum ada laporan.";
  const jam = (ms: number) =>
    new Date(ms).toLocaleTimeString("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit" });
  return rows
    .map((r) => `${IKON[r.keadaan]} ${r.nama}: ${r.keadaan}${r.aktivitas ? ` (${r.aktivitas})` : ""}, ${jam(r.dilaporkanMs)}`)
    .join("\n");
}

export async function sambil<T>(nama: string, aktivitas: string, fn: () => Promise<T>): Promise<T> {
  lapor(nama, "kerja", aktivitas);
  try {
    const hasil = await fn();
    lapor(nama, "nganggur");
    return hasil;
  } catch (err) {
    lapor(nama, "error", err instanceof Error ? err.message.slice(0, 60) : "error");
    throw err;
  }
}
