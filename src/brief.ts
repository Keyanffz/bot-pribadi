import { googleSiap } from "./google.ts";
import { daftarAcara, isDeadline, teksAcara } from "./jadwal.ts";
import { kirimPemilik } from "./kirim.ts";
import { daftarTugas } from "./penjadwal.ts";
import { slotKosong } from "./slot.ts";
import { lapor } from "./status.ts";
import { awalHari, geserHari, jamWIB, labelTanggal, menitWIB, tanggalWIB } from "./waktu.ts";

const JAM_BRIEF = 6;
const JAM_AKTIF = { mulai: 7, selesai: 22 };
const SLOT_MINIMAL_MS = 30 * 60_000;

type Bagian = () => Promise<string | undefined>;
const bagianTambahan: { judul: string; isi: Bagian }[] = [];

export function daftarBagianBrief(judul: string, isi: Bagian): void {
  bagianTambahan.push({ judul, isi });
}

async function bagianJadwal(hariIni: string): Promise<string[]> {
  if (!googleSiap()) return ["Jadwal: Google Calendar belum disambungkan."];
  const acara = await daftarAcara(hariIni, geserHari(hariIni, 8));
  const besok = awalHari(geserHari(hariIni, 1));
  const hariIniSaja = acara.filter((a) => a.mulai < besok && !isDeadline(a));
  const deadline = acara.filter((a) => isDeadline(a) && a.mulai < awalHari(geserHari(hariIni, 8)));

  const sibuk = hariIniSaja.filter((a) => !a.seharian);
  const batas = {
    mulai: awalHari(hariIni) + JAM_AKTIF.mulai * 3600_000,
    selesai: awalHari(hariIni) + JAM_AKTIF.selesai * 3600_000,
  };
  const kosong = slotKosong(sibuk, batas, SLOT_MINIMAL_MS);

  return [
    "Jadwal hari ini",
    teksAcara(hariIniSaja, "  Tidak ada acara.").split("\n").slice(hariIniSaja.length ? 1 : 0).join("\n"),
    "",
    "Deadline 7 hari ke depan",
    deadline.length
      ? deadline.map((d) => `  ${labelTanggal(tanggalWIB(d.mulai))}: ${d.judul.replace(/^deadline\s*:?\s*/i, "")}`).join("\n")
      : "  Tidak ada.",
    "",
    `Slot kosong (${JAM_AKTIF.mulai}.00–${JAM_AKTIF.selesai}.00)`,
    kosong.length ? kosong.map((k) => `  ${jamWIB(k.mulai)}–${jamWIB(k.selesai)}`).join("\n") : "  Tidak ada.",
  ];
}

export async function buatBrief(): Promise<string> {
  const hariIni = tanggalWIB();
  const baris = [`Brief ${labelTanggal(hariIni)}`, "", ...(await bagianJadwal(hariIni))];
  for (const b of bagianTambahan) {
    const isi = await b.isi().catch((err: unknown) => {
      console.error(`brief ${b.judul}:`, err);
      return "  (gagal dimuat)";
    });
    if (isi) baris.push("", b.judul, isi);
  }
  return baris.join("\n");
}

daftarTugas({
  nama: "brief-pagi",
  modul: "brief",
  periode: (now) => (menitWIB(now) >= JAM_BRIEF * 60 ? tanggalWIB(now) : undefined),
  async jalan() {
    lapor("brief", "kerja", "menyusun brief pagi");
    await kirimPemilik(await buatBrief());
    lapor("brief", "nganggur");
  },
});
