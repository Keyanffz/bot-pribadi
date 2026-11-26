import { getKv, setKv } from "./db.ts";
import { lapor } from "./status.ts";

export type Tugas = {
  nama: string;
  modul: string;
  periode: (now: number) => string | undefined;
  jalan: () => Promise<void>;
};

const COBA_ULANG_MS = 10 * 60_000;
const tugas: Tugas[] = [];
const gagalTerakhir = new Map<string, number>();
let sedangJalan = false;

export function daftarTugas(t: Tugas): void {
  tugas.push(t);
}

export async function putar(now = Date.now()): Promise<void> {
  if (sedangJalan) return;
  sedangJalan = true;
  try {
    for (const t of tugas) {
      const periode = t.periode(now);
      if (!periode || getKv(`tugas:${t.nama}`) === periode) continue;
      if (now - (gagalTerakhir.get(t.nama) ?? 0) < COBA_ULANG_MS) continue;
      try {
        await t.jalan();
        setKv(`tugas:${t.nama}`, periode);
        gagalTerakhir.delete(t.nama);
      } catch (err) {
        console.error(`tugas ${t.nama}:`, err);
        gagalTerakhir.set(t.nama, now);
        lapor(t.modul, "error", `${t.nama} gagal`);
      }
    }
  } finally {
    sedangJalan = false;
  }
}
