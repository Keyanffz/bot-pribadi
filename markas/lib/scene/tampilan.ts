export interface Rakitan {
  tipe: "laki" | "perempuan";
  rambut: string;
  hijab: boolean;
  // Patch dada kiri: kelas_developer atau kelas_data_science; null tanpa patch.
  patch: string | null;
  ketua: boolean;
  warna: { kulit: string; rambut: string; celana: string; tali_kokard: string };
}

// true/false untuk bagian yang bisa diganti, null untuk bagian tetap (kepala, badan, lengan, kokard).
export function bagianTampil(r: Rakitan, name: string): boolean | null {
  if (/^rambut_\d$/.test(name)) return name === r.rambut;
  if (name.startsWith("kelas_")) return name === r.patch;
  if (name === "aksesoris_ketua") return r.ketua;
  // Set rok menggantikan paha dan betis bercelana saat badan perempuan memakai hijab.
  if (/^perempuan_rok_(paha|betis)_[lr]$/.test(name)) return r.hijab;
  if (/^perempuan_(paha|betis)_[lr]$/.test(name)) return !r.hijab;
  return null;
}

export const MATERIAL_WARNA = ["kulit", "rambut", "celana", "tali_kokard"] as const;
