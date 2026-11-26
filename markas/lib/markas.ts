import type { Klip, Tujuan } from "./scene/keadaan";
import type { Rakitan } from "./scene/tampilan";

export type Keadaan = "kerja" | "nganggur" | "error" | "mati";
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

export const RUANG: Record<Ruang, { judul: string; kelas: string; pintu: string }> = {
  pribadi: { judul: "Ruang Pribadi", kelas: "developer", pintu: "door_developer" },
  radar: { judul: "Ruang Radar", kelas: "data_science", pintu: "door_data_science" },
  tk: { judul: "Ruang TK", kelas: "koordinator", pintu: "door_koordinator" },
};

const URUTAN = ["chat", "jadwal", "keuangan", "logbook", "brief", "telegram", "whatsapp", "radar", "tk"];

const urutNomor = (names: string[], prefix: string) =>
  names
    .filter((n) => n.startsWith(prefix))
    .sort((a, b) => a.slice(prefix.length).localeCompare(b.slice(prefix.length), "en", { numeric: true }));

function titikRuang(ruang: Ruang, names: string[]) {
  if (ruang === "tk") {
    return { kursi: urutNomor(names, "seat_koordinator_"), istirahat: urutNomor(names, "seat_tamu_"), berdiri: [] };
  }
  const k = RUANG[ruang].kelas;
  return {
    kursi: urutNomor(names, `seat_${k}_`),
    istirahat: urutNomor(names, `rest_${k}_`),
    berdiri: urutNomor(names, `stand_${k}_`),
  };
}

const urut = (a: SnapshotBot, b: SnapshotBot) => {
  const ia = URUTAN.indexOf(a.nama);
  const ib = URUTAN.indexOf(b.nama);
  return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.nama.localeCompare(b.nama);
};

export const butuhBantuan = (b: SnapshotBot) => b.keadaan === "error" || b.aktivitas === "batas token";

// Kerja = duduk mengetik di mejanya; nganggur = meja istirahat (beanbag, lalu titik berdiri);
// error atau lewat batas token = angkat tangan di mejanya; mati = keluar gedung.
export function tujuanBot(bots: SnapshotBot[], names: string[]): Map<string, Tujuan> {
  const out = new Map<string, Tujuan>();
  for (const ruang of Object.keys(RUANG) as Ruang[]) {
    const t = titikRuang(ruang, names);
    const isi = bots.filter((b) => b.ruang === ruang).sort(urut);
    let istirahat = 0;
    isi.forEach((b, i) => {
      const kursi = t.kursi[i % Math.max(1, t.kursi.length)];
      if (b.keadaan === "mati" || !kursi) return void out.set(b.nama, { kind: "keluar" });
      if (butuhBantuan(b)) return void out.set(b.nama, { kind: "duduk", point: kursi, clip: "angkat_tangan" });
      if (b.keadaan === "kerja") return void out.set(b.nama, { kind: "duduk", point: kursi, clip: "duduk_ngetik" });
      const j = istirahat++;
      const rest = t.istirahat[j];
      const stand = t.berdiri[j - t.istirahat.length];
      if (rest) out.set(b.nama, { kind: "duduk", point: rest, clip: "duduk_santai" as Klip });
      else if (stand) out.set(b.nama, { kind: "berdiri", point: stand, clip: "diam" });
      else out.set(b.nama, { kind: "duduk", point: kursi, clip: "duduk_santai" });
    });
  }
  return out;
}

// Warna layar laptop per kursi: kunci "<kelas>_<kode>", sama dengan Dunia.layar.
export function warnaLayar(bots: SnapshotBot[], names: string[]): Map<string, string> {
  const out = new Map<string, string>();
  const tujuan = tujuanBot(bots, names);
  for (const b of bots) {
    for (const [nama, t] of tujuan) {
      if (nama !== b.nama || t.kind !== "duduk" || !t.point.startsWith("seat_")) continue;
      out.set(t.point.slice("seat_".length), butuhBantuan(b) ? "#dc2626" : b.keadaan === "kerja" ? "#2563eb" : "#44403c");
    }
  }
  return out;
}

const KULIT = ["#e0ac69", "#c68642", "#8d5524", "#f1c27d"];
const WARNA_RAMBUT = ["#2b1b17", "#1c1917", "#4a2c1d", "#0f172a"];
const CELANA = ["#1f2937", "#334155", "#3f3f46", "#1e3a8a", "#14532d"];
const KOKARD: Record<Ruang, string> = { pribadi: "#7f1d1d", radar: "#1d4ed8", tk: "#15803d" };

function hash(s: string): number {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

export function rakitanBot(nama: string, ruang: Ruang): Rakitan {
  const h = hash(nama);
  const perempuan = h % 2 === 1;
  const rambut = perempuan ? ["rambut_3", "rambut_4", "rambut_5"][h % 3]! : ["rambut_1", "rambut_2"][h % 2]!;
  return {
    tipe: perempuan ? "perempuan" : "laki",
    rambut,
    hijab: rambut === "rambut_5",
    patch: null,
    ketua: false,
    warna: {
      kulit: KULIT[h % KULIT.length]!,
      rambut: WARNA_RAMBUT[(h >> 3) % WARNA_RAMBUT.length]!,
      celana: CELANA[(h >> 5) % CELANA.length]!,
      tali_kokard: KOKARD[ruang],
    },
  };
}

export const formatToken = (n: number) => (n >= 1_000_000 ? `${(n / 1e6).toFixed(1)}jt` : n >= 1000 ? `${Math.round(n / 1000)}rb` : String(n));
