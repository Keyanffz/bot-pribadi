export type Tombol = { teks: string; data: string };

type Pengirim = (teks: string, tombol?: Tombol[]) => Promise<void>;

let pengirim: Pengirim | undefined;

export function setPengirim(fn: Pengirim): void {
  pengirim = fn;
}

export async function kirimPemilik(teks: string, tombol?: Tombol[]): Promise<void> {
  if (!pengirim) throw new Error("belum ada saluran untuk mengirim pesan");
  await pengirim(teks, tombol);
}
