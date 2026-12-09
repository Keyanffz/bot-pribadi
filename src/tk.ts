import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { config, FITUR_SERVER } from "./config.ts";
import { kirimPemilik } from "./kirim.ts";
import { daftarKonfirmasi, tunggu } from "./konfirmasi.ts";
import { daftarTugas } from "./penjadwal.ts";

// Bot tidak menjalankan apa pun: cuma membuat penanda kosong yang dipantau systemd (scripts/tk/),
// lalu membaca hasil yang ditulis scripts/tk/aksi.sh.
const AKSI = ["restart", "update", "update-be", "update-fe"] as const;
type Aksi = (typeof AKSI)[number];

const HASIL = process.env.TK_HASIL_DIR || "/var/lib/bot-pribadi-tk";
const KONFIRMASI_MS = 2 * 60_000;
// Lebih lama dari TimeoutStartSec unit (30 menit): status "jalan" setua ini berarti skripnya mati tanpa laporan.
const PUTUS_MS = 35 * 60_000;

const penanda = (aksi: Aksi) => join(config.dataDir, "aksi", `${aksi}-tk`);

export type Hasil = {
  id: string;
  status: "jalan" | "berhasil" | "gagal";
  mulaiMs: number;
  langkah: string;
  commit: { nama: "BE" | "FE"; sebelum: string; sesudah: string }[];
};

// Hanya nilai berbentuk wajar yang diteruskan ke chat.
export function bacaHasil(aksi: Aksi): Hasil | undefined {
  let isi: string;
  try {
    isi = readFileSync(join(HASIL, aksi), "utf8");
  } catch {
    return undefined;
  }
  const nilai = new Map(isi.split("\n").map((b) => [b.split("=", 1)[0], b.slice(b.indexOf("=") + 1)]));
  const ambil = (kunci: string, pola: RegExp) => {
    const v = nilai.get(kunci) ?? "";
    return pola.test(v) ? v : "";
  };
  const id = ambil("id", /^\d+-\d+$/);
  const status = ambil("status", /^(jalan|berhasil|gagal)$/) as Hasil["status"] | "";
  if (!id || !status) return undefined;
  const hash = (kunci: string) => ambil(kunci, /^[0-9a-f]{4,40}$/) || "?";
  return {
    id,
    status,
    mulaiMs: Number(ambil("mulai", /^\d+$/)) * 1000,
    langkah: ambil("langkah", /^[\w .-]{1,60}$/),
    commit: (["BE", "FE"] as const).map((nama) => ({
      nama,
      sebelum: hash(`${nama.toLowerCase()}_sebelum`),
      sesudah: hash(`${nama.toLowerCase()}_sesudah`),
    })),
  };
}

const masihJalan = (h: Hasil, now: number) => h.status === "jalan" && now - h.mulaiMs <= PUTUS_MS;

const JUDUL: Record<Aksi, string> = { restart: "Restart TK", update: "Update TK", "update-be": "Update TK (BE)", "update-fe": "Update TK (FE)" };

export function teksHasil(aksi: Aksi, h: Hasil): string {
  const judul = JUDUL[aksi];
  const kepala =
    h.status === "berhasil"
      ? `✅ ${judul} berhasil.`
      : h.status === "gagal"
        ? `❌ ${judul} gagal di langkah: ${h.langkah || "tidak diketahui"}.`
        : `❌ ${judul} terputus tanpa hasil, langkah terakhir: ${h.langkah || "tidak diketahui"}.`;
  const commit = h.commit.map((c) => `${c.nama}: ${c.sebelum}${c.sebelum === c.sesudah ? " (tetap)" : ` → ${c.sesudah}`}`);
  const saran = h.status === "berhasil" ? [] : [`Tidak ada rollback otomatis. Log di server: journalctl -u bot-pribadi-tk@${aksi}`];
  return [kepala, ...commit, ...saran].join("\n");
}

function halangan(): string | undefined {
  if (!existsSync(HASIL)) return "Aksi TK belum dipasang di server ini (scripts/tk/pasang.sh).";
  const antre = AKSI.find((a) => existsSync(penanda(a)));
  if (antre) return `Permintaan ${JUDUL[antre]} sebelumnya belum diambil systemd. Kalau terus begini, cek unit bot-pribadi-tk@${antre}.path di server.`;
  const jalan = AKSI.find((a) => {
    const h = bacaHasil(a);
    return h && masihJalan(h, Date.now());
  });
  if (jalan) return `${JUDUL[jalan]} masih berjalan. Tunggu hasilnya dulu.`;
}

const TANYA: Record<Aksi, string> = {
  restart: "Restart TK (app, queue, scheduler, fe)? Situs bisa putus sebentar.",
  update: "Update TK BE dan FE: backup DB, git pull keduanya, build, up, migrate, lalu cek API dan situs. Tidak ada rollback otomatis. Lanjut?",
  "update-be": "Update TK BE saja: backup DB, git pull be, build app/queue/scheduler, up, migrate, cek API. FE tidak disentuh. Lanjut?",
  "update-fe": "Update TK FE saja: git pull fe, build fe, up, cek situs. BE dan database tidak disentuh. Lanjut?",
};

const PERINTAH: Record<string, Aksi> = { "/restart tk": "restart", "/update tk": "update", "/update tk be": "update-be", "/update tk fe": "update-fe" };

// Dicocokkan dengan teks utuh, supaya variasi apa pun tidak jatuh ke AI atau tebakan niat.
export function perintahTk(teks: string): string | undefined {
  if (!FITUR_SERVER || !/^\/(restart|update)/i.test(teks)) return undefined;
  const aksi = PERINTAH[teks];
  if (!aksi) return "Perintahnya harus persis: /restart tk, /update tk (BE dan FE), /update tk be, atau /update tk fe.";
  const halang = halangan();
  if (halang) return halang;
  tunggu("tk", aksi, KONFIRMASI_MS);
  return `${TANYA[aksi]}\nBalas "ya" dalam 2 menit untuk menjalankan, atau "tidak" untuk batal.`;
}

daftarKonfirmasi("tk", {
  async ya(data) {
    const aksi = AKSI.find((a) => a === data);
    if (!aksi) return "Aksi tidak dikenal.";
    const halang = halangan();
    if (halang) return halang;
    mkdirSync(dirname(penanda(aksi)), { recursive: true });
    writeFileSync(penanda(aksi), "", { flag: "wx" });
    return `Oke, ${JUDUL[aksi]} dijalankan. Hasilnya kukirim setelah selesai.`;
  },
  tidak: () => "Oke, TK tidak diapa-apakan.",
});

// Penjadwal menyimpan periode terakhir di database, jadi tiap hasil terkirim sekali walau bot restart.
for (const aksi of FITUR_SERVER ? AKSI : []) {
  let siap: Hasil | undefined;
  daftarTugas({
    nama: `tk-hasil-${aksi}`,
    // Bukan "tk": nama itu dipakai laporan bot TK di /status dan Markas.
    modul: "chat",
    periode(now) {
      siap = bacaHasil(aksi);
      if (!siap || masihJalan(siap, now)) return undefined;
      return `${siap.id}:${siap.status}`;
    },
    async jalan() {
      if (siap) await kirimPemilik(teksHasil(aksi, siap));
    },
  });
}
