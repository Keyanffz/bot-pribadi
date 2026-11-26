import { completeJson } from "./ai.ts";
import { google, googleSiap } from "./google.ts";
import { daftarKonfirmasi, tunggu } from "./konfirmasi.ts";
import { awalHari, geserHari, hariKe, jamWIB, labelTanggal, tanggalWIB } from "./waktu.ts";

const API = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const BELUM_SIAP = "Google Calendar belum disambungkan (GOOGLE_* di env kosong).";

type EventApi = {
  summary?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
};

export type Acara = { judul: string; mulai: number; selesai: number; seharian: boolean };

export async function daftarAcara(dari: string, sampai: string): Promise<Acara[]> {
  const q = new URLSearchParams({
    timeMin: new Date(awalHari(dari)).toISOString(),
    timeMax: new Date(awalHari(sampai)).toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "250",
    timeZone: "Asia/Jakarta",
  });
  const data = await google<{ items?: EventApi[] }>(`${API}?${q}`);
  return (data.items ?? []).map((e) => {
    const seharian = Boolean(e.start?.date);
    return {
      judul: e.summary || "(tanpa judul)",
      seharian,
      mulai: seharian ? awalHari(e.start?.date ?? dari) : Date.parse(e.start?.dateTime ?? ""),
      selesai: seharian ? awalHari(e.end?.date ?? dari) : Date.parse(e.end?.dateTime ?? ""),
    };
  });
}

export const isDeadline = (a: Acara) => a.seharian && /^deadline\b/i.test(a.judul);

export function teksAcara(acara: Acara[], kosong = "Tidak ada acara."): string {
  if (acara.length === 0) return kosong;
  const perHari = new Map<string, string[]>();
  for (const a of [...acara].sort((x, y) => x.mulai - y.mulai)) {
    const hari = tanggalWIB(a.mulai);
    const waktu = a.seharian ? "seharian" : `${jamWIB(a.mulai)}–${jamWIB(a.selesai)}`;
    perHari.set(hari, [...(perHari.get(hari) ?? []), `  ${waktu} ${a.judul}`]);
  }
  return [...perHari].map(([hari, baris]) => [labelTanggal(hari), ...baris].join("\n")).join("\n");
}

function rentangDari(teks: string): { dari: string; sampai: string; judul: string } | undefined {
  const t = teks.toLowerCase();
  const hariIni = tanggalWIB();
  if (/\bminggu depan\b/.test(t)) {
    const senin = geserHari(hariIni, ((8 - hariKe(hariIni)) % 7) || 7);
    return { dari: senin, sampai: geserHari(senin, 7), judul: "Jadwal minggu depan" };
  }
  if (/\bminggu ini\b/.test(t)) {
    const senin = geserHari(hariIni, ((8 - hariKe(hariIni)) % 7) || 7);
    return { dari: hariIni, sampai: senin, judul: "Jadwal minggu ini" };
  }
  if (/\blusa\b/.test(t)) return { dari: geserHari(hariIni, 2), sampai: geserHari(hariIni, 3), judul: "Jadwal lusa" };
  if (/\bbesok\b/.test(t)) return { dari: geserHari(hariIni, 1), sampai: geserHari(hariIni, 2), judul: "Jadwal besok" };
  if (/\bhari ini\b/.test(t)) return { dari: hariIni, sampai: geserHari(hariIni, 1), judul: "Jadwal hari ini" };
  return undefined;
}

const TANYA_JADWAL = /\b(jadwal|agenda|acara|ada apa|kegiatan apa|deadline)\b/i;
const TAMBAH =
  /^(jadwalkan\b|(tambah|tambahkan|buat|bikin|catat)\s+(jadwal|acara|rapat|deadline|event|janji|kelas|meeting|agenda)\b)|\bke kalender\b/i;

export async function bacaJadwal(teks: string, paksa = false): Promise<string | undefined> {
  if (!paksa && !TANYA_JADWAL.test(teks)) return undefined;
  const r = rentangDari(teks) ?? (paksa ? rentangDari("hari ini") : undefined);
  if (!r) return undefined;
  if (!googleSiap()) return BELUM_SIAP;
  return `${r.judul}\n${teksAcara(await daftarAcara(r.dari, r.sampai))}`;
}

type Usulan = { judul: string; tanggal: string; mulai: string | null; selesai: string | null; seharian: boolean };

function validasiUsulan(data: unknown): Usulan | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const { judul, tanggal, mulai, selesai, seharian } = data as Record<string, unknown>;
  const jam = (v: unknown) => (typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null);
  if (typeof judul !== "string" || !judul.trim()) return undefined;
  if (typeof tanggal !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(tanggal) || Number.isNaN(awalHari(tanggal))) return undefined;
  const m = jam(mulai);
  const isDl = /^deadline\b/i.test(judul.trim());
  return {
    judul: judul.trim().slice(0, 120),
    tanggal,
    mulai: isDl ? null : m,
    selesai: isDl || !m ? null : jam(selesai),
    seharian: isDl || seharian === true || !m,
  };
}

function jamKeMs(tanggal: string, jam: string): number {
  return Date.parse(`${tanggal}T${jam}:00+07:00`);
}

function rentangUsulan(u: Usulan): { mulai: number; selesai: number } {
  if (u.seharian || !u.mulai) return { mulai: awalHari(u.tanggal), selesai: awalHari(geserHari(u.tanggal, 1)) };
  const mulai = jamKeMs(u.tanggal, u.mulai);
  const selesai = u.selesai ? jamKeMs(u.tanggal, u.selesai) : mulai + 3600_000;
  return { mulai, selesai: selesai > mulai ? selesai : mulai + 3600_000 };
}

function teksUsulan(u: Usulan): string {
  const r = rentangUsulan(u);
  const waktu = u.seharian ? "seharian" : `${jamWIB(r.mulai)}–${jamWIB(r.selesai)}`;
  return `${labelTanggal(u.tanggal)}, ${waktu}: ${u.judul}`;
}

export async function tambahJadwal(teks: string): Promise<string | undefined> {
  if (!TAMBAH.test(teks)) return undefined;
  if (!googleSiap()) return BELUM_SIAP;
  const hariIni = tanggalWIB();
  const data = await completeJson(
    "jadwal",
    [
      {
        role: "system",
        content: `Ubah permintaan menjadi satu acara kalender. Hari ini ${labelTanggal(hariIni)} (${hariIni}), zona WIB.
Balas HANYA JSON: {"judul":"...","tanggal":"YYYY-MM-DD","mulai":"HH:MM"|null,"selesai":"HH:MM"|null,"seharian":true|false}
Hari tanpa keterangan minggu berarti yang terdekat ke depan. Kalau tentang deadline, judul diawali "Deadline " dan seharian true.
Kalau bukan permintaan menambah acara atau tanggalnya tidak bisa ditentukan: {"acara":null}`,
      },
      { role: "user", content: teks },
    ],
    "mengurai acara",
  );
  const usulan = validasiUsulan(data);
  if (!usulan) return "Belum paham acaranya. Coba sebut judul dan harinya, misalnya \"tambah rapat Kamis jam 10\".";
  tunggu("jadwal", usulan, 30 * 60_000);
  return `Tambah ke kalender?\n${teksUsulan(usulan)}\nBalas ya atau tidak.`;
}

daftarKonfirmasi("jadwal", {
  async ya(data) {
    const u = validasiUsulan(data);
    if (!u) return "Data acara rusak, tidak ditulis.";
    const body = u.seharian
      ? { summary: u.judul, start: { date: u.tanggal }, end: { date: geserHari(u.tanggal, 1) } }
      : (() => {
          const r = rentangUsulan(u);
          return {
            summary: u.judul,
            start: { dateTime: new Date(r.mulai).toISOString(), timeZone: "Asia/Jakarta" },
            end: { dateTime: new Date(r.selesai).toISOString(), timeZone: "Asia/Jakarta" },
          };
        })();
    await google(API, { method: "POST", json: body });
    return `Ditambahkan: ${teksUsulan(u)}`;
  },
  tidak: () => "Oke, tidak jadi ditambahkan.",
});
