export type ModelOR = { id: string; nama: string; prompt: number; completion: number };

export type Perubahan = {
  gratisBaru: ModelOR[];
  turunHarga: { model: ModelOR; dari: ModelOR }[];
};

type ModelApi = { id?: unknown; name?: unknown; pricing?: { prompt?: unknown; completion?: unknown } };

export function dariApi(data: unknown): ModelOR[] {
  const daftar = (data as { data?: unknown })?.data;
  if (!Array.isArray(daftar)) return [];
  return daftar.flatMap((m: ModelApi) => {
    const prompt = Number(m.pricing?.prompt);
    const completion = Number(m.pricing?.completion);
    if (typeof m.id !== "string" || !Number.isFinite(prompt) || !Number.isFinite(completion)) return [];
    return [{ id: m.id, nama: typeof m.name === "string" ? m.name : m.id, prompt, completion }];
  });
}

export const isGratis = (m: ModelOR) => m.prompt === 0 && m.completion === 0;

export function bandingkan(lama: ModelOR[], baru: ModelOR[]): Perubahan {
  const sebelum = new Map(lama.map((m) => [m.id, m]));
  const gratisBaru: ModelOR[] = [];
  const turunHarga: Perubahan["turunHarga"] = [];
  for (const m of baru) {
    const s = sebelum.get(m.id);
    if (isGratis(m)) {
      if (!s || !isGratis(s)) gratisBaru.push(m);
      continue;
    }
    if (s && m.prompt <= s.prompt && m.completion <= s.completion && (m.prompt < s.prompt || m.completion < s.completion)) {
      turunHarga.push({ model: m, dari: s });
    }
  }
  return { gratisBaru, turunHarga };
}
