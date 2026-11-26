export type Rentang = { mulai: number; selesai: number };

export function slotKosong(sibuk: Rentang[], batas: Rentang, minimalMs: number): Rentang[] {
  const urut = sibuk
    .map((r) => ({ mulai: Math.max(r.mulai, batas.mulai), selesai: Math.min(r.selesai, batas.selesai) }))
    .filter((r) => r.selesai > r.mulai)
    .sort((a, b) => a.mulai - b.mulai);

  const kosong: Rentang[] = [];
  let kursor = batas.mulai;
  for (const r of urut) {
    if (r.mulai - kursor >= minimalMs) kosong.push({ mulai: kursor, selesai: r.mulai });
    kursor = Math.max(kursor, r.selesai);
  }
  if (batas.selesai - kursor >= minimalMs) kosong.push({ mulai: kursor, selesai: batas.selesai });
  return kosong;
}
