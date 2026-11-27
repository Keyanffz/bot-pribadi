export const WIB_MS = 7 * 3600_000;
export const HARI_MS = 86_400_000;

const NAMA_HARI = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const BULAN_PANJANG = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const NAMA_BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

export function tanggalWIB(ms = Date.now()): string {
  return new Date(ms + WIB_MS).toISOString().slice(0, 10);
}

export function awalHari(tanggal: string): number {
  return Date.parse(`${tanggal}T00:00:00+07:00`);
}

export function geserHari(tanggal: string, n: number): string {
  return tanggalWIB(awalHari(tanggal) + n * HARI_MS);
}

export function hariKe(tanggal: string): number {
  return new Date(awalHari(tanggal) + WIB_MS).getUTCDay();
}

export function jamWIB(ms: number): string {
  return new Date(ms + WIB_MS).toISOString().slice(11, 16).replace(":", ".");
}

export function menitWIB(ms = Date.now()): number {
  const d = new Date(ms + WIB_MS);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

export function labelTanggal(tanggal: string): string {
  const [, bulan, hari] = tanggal.split("-").map(Number);
  return `${NAMA_HARI[hariKe(tanggal)]} ${hari} ${NAMA_BULAN[(bulan ?? 1) - 1]}`;
}

// "Jumat, 27 November 2026", format kolom tanggal di sheet logbook.
export function tanggalPanjang(tanggal: string): string {
  const [tahun, bulan, hari] = tanggal.split("-").map(Number);
  return `${NAMA_HARI[hariKe(tanggal)]}, ${hari} ${BULAN_PANJANG[(bulan ?? 1) - 1]} ${tahun}`;
}
