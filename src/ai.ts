import { aiKey, aiModel, batasToken, config } from "./config.ts";
import { lapor } from "./status.ts";
import { catatToken, tokenHariIni } from "./token.ts";

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

type Completion = {
  model?: string;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  choices?: { message?: { content?: string | null } }[];
};

export class BatasTokenError extends Error {}

export async function complete(modul: string, messages: ChatMessage[], aktivitas = "memanggil AI"): Promise<string> {
  const batas = batasToken(modul);
  const pakai = tokenHariIni(modul);
  if (pakai !== undefined && pakai >= batas) {
    lapor(modul, "error", "batas token");
    throw new BatasTokenError(
      `Batas token harian modul ${modul} habis (${pakai.toLocaleString("id-ID")} dari ${batas.toLocaleString("id-ID")}). Coba lagi besok.`,
    );
  }

  lapor(modul, "kerja", aktivitas);
  try {
    const res = await fetch(`${config.aiBaseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${aiKey(modul)}` },
      body: JSON.stringify({ model: aiModel(modul), messages, stream: false }),
      signal: AbortSignal.timeout(90_000),
    });
    if (!res.ok) throw new Error(`9router ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = (await res.json()) as Completion;
    const u = data.usage;
    catatToken(modul, data.model ?? aiModel(modul), u?.total_tokens ?? (u?.prompt_tokens ?? 0) + (u?.completion_tokens ?? 0));
    const text = data.choices?.[0]?.message?.content;
    if (!text) throw new Error("9router mengembalikan jawaban kosong");
    lapor(modul, "nganggur");
    return text;
  } catch (err) {
    lapor(modul, "error", err instanceof Error ? err.message.slice(0, 60) : "error");
    throw err;
  }
}

// Pesan suara -> teks lewat /audio/transcriptions 9router (bawaan: Codex Transcription, ikut login Codex).
export async function transkrip(audio: Uint8Array, namaFile = "suara.ogg"): Promise<string> {
  lapor("chat", "kerja", "mendengarkan pesan suara");
  try {
    const form = new FormData();
    form.append("model", aiModel("suara"));
    form.append("file", new Blob([audio as Uint8Array<ArrayBuffer>]), namaFile);
    const res = await fetch(`${config.aiBaseUrl}/audio/transcriptions`, {
      method: "POST",
      headers: { authorization: `Bearer ${aiKey("chat")}` },
      body: form,
      signal: AbortSignal.timeout(90_000),
    });
    if (!res.ok) throw new Error(`9router transkrip ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = (await res.json()) as { text?: string };
    lapor("chat", "nganggur");
    return data.text?.trim() ?? "";
  } catch (err) {
    lapor("chat", "error", "gagal transkrip suara");
    throw err;
  }
}

export async function completeJson(modul: string, messages: ChatMessage[], aktivitas?: string): Promise<unknown> {
  const jawaban = await complete(modul, messages, aktivitas);
  const isi = jawaban.replace(/^\s*```(?:json)?/, "").replace(/```\s*$/, "").trim();
  try {
    return JSON.parse(isi);
  } catch {
    return undefined;
  }
}
