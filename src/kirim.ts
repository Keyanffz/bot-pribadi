type Pengirim = (teks: string) => Promise<void>;

let pengirim: Pengirim | undefined;

export function setPengirim(fn: Pengirim): void {
  pengirim = fn;
}

export async function kirimPemilik(teks: string): Promise<void> {
  if (!pengirim) throw new Error("belum ada saluran untuk mengirim pesan");
  await pengirim(teks);
}
