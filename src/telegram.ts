import { setTimeout as sleep } from "node:timers/promises";
import { config } from "./config.ts";
import { getKv, setKv } from "./db.ts";
import { lapor } from "./status.ts";

type Update = {
  update_id: number;
  message?: {
    chat: { id: number; type: string };
    text?: string;
    caption?: string;
    photo?: { file_id: string; file_size?: number }[];
  };
};

export type Pesan = { teks: string; foto?: Uint8Array };

type ApiResponse<T> = { ok: boolean; result: T; description?: string };

const MAX_TEXT = 4000;

async function call<T>(method: string, body: object, timeoutMs = 30_000): Promise<T> {
  const res = await fetch(`https://api.telegram.org/bot${config.telegramToken}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = (await res.json()) as ApiResponse<T>;
  if (!data.ok) throw new Error(`Telegram ${method}: ${data.description ?? res.status}`);
  return data.result;
}

export async function send(chatId: number, text: string): Promise<void> {
  for (let i = 0; i < text.length; i += MAX_TEXT) {
    await call("sendMessage", { chat_id: chatId, text: text.slice(i, i + MAX_TEXT) });
  }
}

async function unduhFoto(fileId: string): Promise<Uint8Array> {
  const file = await call<{ file_path?: string }>("getFile", { file_id: fileId });
  if (!file.file_path) throw new Error("Telegram getFile tanpa file_path");
  const res = await fetch(`https://api.telegram.org/file/bot${config.telegramToken}/${file.file_path}`, {
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`Telegram unduh foto ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

export async function poll(onPesan: (pesan: Pesan) => Promise<string>): Promise<never> {
  let offset = Number(getKv("telegram_offset") ?? 0);
  for (;;) {
    lapor("telegram", "nganggur", "menunggu pesan");
    let updates: Update[];
    try {
      updates = await call<Update[]>("getUpdates", { offset, timeout: 50, allowed_updates: ["message"] }, 65_000);
    } catch (err) {
      console.error(err);
      lapor("telegram", "error", "gagal mengambil pesan");
      await sleep(5_000);
      continue;
    }
    for (const update of updates) {
      offset = update.update_id + 1;
      setKv("telegram_offset", String(offset));
      const msg = update.message;
      if (!msg || msg.chat.type !== "private" || msg.chat.id !== config.ownerChatId) continue;
      const foto = msg.photo?.at(-1);
      if (!msg.text && !foto) continue;

      lapor("telegram", "kerja", "memproses pesan");
      call("sendChatAction", { chat_id: msg.chat.id, action: "typing" }).catch(() => {});
      let reply: string;
      try {
        reply = await onPesan({
          teks: msg.text ?? msg.caption ?? "",
          foto: foto ? await unduhFoto(foto.file_id) : undefined,
        });
      } catch (err) {
        console.error(err);
        reply = "Maaf, ada error. Coba lagi sebentar lagi.";
      }
      await send(msg.chat.id, reply).catch((err: unknown) => console.error(err));
    }
  }
}
