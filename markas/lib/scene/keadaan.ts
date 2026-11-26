export type Klip =
  | "diam"
  | "jalan"
  | "mundur"
  | "belok_kiri"
  | "belok_kanan"
  | "duduk"
  | "berdiri"
  | "duduk_ngetik"
  | "duduk_santai"
  | "angkat_tangan"
  | "ngomong";

// Ke mana avatar pergi dan klip apa yang main di sana. Nama titik mengikuti gedung.glb.
export type Tujuan =
  | { kind: "keluar" }
  | { kind: "duduk"; point: string; clip: Klip }
  | { kind: "berdiri"; point: string; clip: Klip; via?: string[] };

export const sameTujuan = (a: Tujuan, b: Tujuan) => JSON.stringify(a) === JSON.stringify(b);
