import { aiBaseUrl, aiKey, aiModel, aiReasoning, batasToken } from "./config.ts";
import { lapor } from "./status.ts";
import { catatToken, tokenHariIni } from "./token.ts";

type BagianPesan = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
export type ChatMessage =
  | { role: "system" | "assistant"; content: string }
  | { role: "user"; content: string | BagianPesan[] };

type Completion = {
  model?: string;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  choices?: { message?: { content?: string | null } }[];
};

export class BatasTokenError extends Error {}

// slice() bisa memotong emoji (surrogate pair) di tengah; JSON-nya lolos dari JSON.stringify tapi ditolak penyedia
// dengan 400 tanpa penjelasan. Semua body ke 9router dibuat lewat sini supaya potongan rusak jadi U+FFFD.
export const jsonAman = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "string" ? x.toWellFormed() : x));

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
    const reasoning = aiReasoning(modul);
    const res = await fetch(`${aiBaseUrl(modul)}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${aiKey(modul)}` },
      body: jsonAman({ model: aiModel(modul), messages, stream: false, ...(reasoning && { reasoning_effort: reasoning }) }),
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
    const res = await fetch(`${aiBaseUrl("suara")}/audio/transcriptions`, {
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

// Model gambar suka menambah baju, mempercantik wajah, dan menggeser komposisi. Aturan ini menahannya;
// instruksi Key tetap dikirim utuh di bagian akhir, tanpa diterjemahkan.
const ATURAN_EDIT = `Edit the attached image. The instruction may be Indonesian: apply its meaning, never write it into the image. Filler like "bikinin gambar dari foto ini" just means "edit this image".

STRICT RULES
1. The instruction is the only thing that may change. Everything else stays the same: subject, identity, face, skin tone, body shape, pose, expression, framing, camera angle, perspective, lens, depth of field, lighting, shadows, color grading, and every object or background element not mentioned.
2. Preserve the source medium and visual style: a photo stays a photo and an illustration stays an illustration. Keep the same realism, detail, grain, and sharpness. No beautifying, retouching, recolor, or style change unless asked.
3. Clothing: keep the original clothes exactly. Never add layers, jackets, or accessories that were not there. Where skin is visible, keep the same amount visible; do not make the subject more covered or more modest than the original.
4. Add nothing unrequested: no text, caption, logo, watermark, border, extra objects, or extra people.
5. Do not crop, zoom, reframe, rotate, or change the aspect ratio or resolution.
6. If the instruction is short or ambiguous, choose the most literal, minimal edit. For a new background, relight and ground the subject to match it but leave the subject itself untouched.
7. Output only the final image.`;

export function susunPromptEdit(instruksi: string): string {
  return `${ATURAN_EDIT}\n\nINSTRUCTION: ${instruksi.trim()}`;
}

export function dataUrlGambar(data: Uint8Array): string {
  const bytes = Buffer.from(data);
  let mime = "jpeg";
  if (bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") mime = "png";
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") mime = "webp";
  return `data:image/${mime};base64,${bytes.toString("base64")}`;
}

// Gambar dari teks lewat /images/generations 9router (bawaan: GPT Image lewat login Codex, ganti lewat AI_MODEL_GAMBAR).
// Dengan `asal`, gambar itu diedit: 9router meneruskan field `image` (data URL) sebagai gambar masukan.
export async function buatGambar(prompt: string, asal?: Uint8Array): Promise<Uint8Array> {
  lapor("chat", "kerja", asal ? "mengedit gambar" : "membuat gambar");
  try {
    const res = await fetch(`${aiBaseUrl("gambar")}/images/generations`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env.AI_KEY_GAMBAR || aiKey("chat")}` },
      body: jsonAman({
        model: aiModel("gambar"),
        prompt: asal ? susunPromptEdit(prompt) : prompt,
        n: 1,
        response_format: "b64_json",
        ...(asal ? { image: dataUrlGambar(asal) } : { size: "1024x1024" }),
      }),
      signal: AbortSignal.timeout(180_000),
    });
    if (!res.ok) throw new Error(`9router gambar ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = (await res.json()) as { data?: { b64_json?: string; url?: string }[] };
    const g = data.data?.[0];
    let hasil: Uint8Array | undefined;
    if (g?.b64_json) hasil = Buffer.from(g.b64_json, "base64");
    else if (g?.url) hasil = new Uint8Array(await (await fetch(g.url, { signal: AbortSignal.timeout(60_000) })).arrayBuffer());
    if (!hasil?.length) throw new Error("9router tidak mengembalikan gambar");
    lapor("chat", "nganggur");
    return hasil;
  } catch (err) {
    lapor("chat", "error", "gagal membuat gambar");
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
