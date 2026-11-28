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
    media_group_id?: string;
    voice?: { file_id: string };
    audio?: { file_id: string; file_name?: string };
    reply_to_message?: { text?: string; caption?: string };
  };
};

type Msg = NonNullable<Update["message"]>;

export type Pesan = { teks: string; foto?: Uint8Array[]; suara?: { data: Uint8Array; nama: string }; kutipan?: string };
export type Balasan = { teks: string; gambar?: Uint8Array };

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

const MAX_CAPTION = 1024;

async function kirimFoto(chatId: number, foto: Uint8Array, caption: string): Promise<void> {
  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append("photo", new Blob([foto as Uint8Array<ArrayBuffer>]), "gambar.png");
  form.append("caption", caption.slice(0, MAX_CAPTION));
  const res = await fetch(`https://api.telegram.org/bot${config.telegramToken}/sendPhoto`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(60_000),
  });
  const data = (await res.json()) as ApiResponse<unknown>;
  if (!data.ok) throw new Error(`Telegram sendPhoto: ${data.description ?? res.status}`);
}

async function unduh(fileId: string): Promise<Uint8Array> {
  const file = await call<{ file_path?: string }>("getFile", { file_id: fileId });
  if (!file.file_path) throw new Error("Telegram getFile tanpa file_path");
  const res = await fetch(`https://api.telegram.org/file/bot${config.telegramToken}/${file.file_path}`, {
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`Telegram unduh file ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

// Album Telegram datang sebagai beberapa pesan dengan media_group_id yang sama; digabung jadi satu.
export function kelompokkan(updates: Update[]): { updateId: number; msgs: Msg[] }[] {
  const hasil: { updateId: number; msgs: Msg[] }[] = [];
  for (const u of updates) {
    const m = u.message;
    const akhir = hasil.at(-1);
    if (m?.media_group_id && akhir?.msgs[0]?.media_group_id === m.media_group_id) {
      akhir.msgs.push(m);
      akhir.updateId = u.update_id;
    } else {
      hasil.push({ updateId: u.update_id, msgs: m ? [m] : [] });
    }
  }
  return hasil;
}

export async function poll(onPesan: (pesan: Pesan) => Promise<Balasan>): Promise<never> {
  let offset = Number(getKv("telegram_offset") ?? 0);
  for (;;) {
    lapor("telegram", "nganggur", "menunggu pesan");
    let updates: Update[];
    try {
      updates = await call<Update[]>("getUpdates", { offset, timeout: 50, allowed_updates: ["message"] }, 65_000);
      // Foto album kadang terbagi ke dua putaran getUpdates: tunggu sebentar dan ambil sisanya.
      const akhir = updates.at(-1);
      if (akhir?.message?.media_group_id) {
        await sleep(1_500);
        const sisa = await call<Update[]>("getUpdates", { offset: akhir.update_id + 1, timeout: 0, allowed_updates: ["message"] });
        updates.push(...sisa);
      }
    } catch (err) {
      console.error(err);
      lapor("telegram", "error", "gagal mengambil pesan");
      await sleep(5_000);
      continue;
    }
    for (const { updateId, msgs } of kelompokkan(updates)) {
      offset = updateId + 1;
      setKv("telegram_offset", String(offset));
      const msg = msgs[0];
      if (!msg) continue;
      if (msg.chat.type !== "private" || msg.chat.id !== config.ownerChatId) {
        // Tanpa log ini, TELEGRAM_OWNER_CHAT_ID yang salah terlihat seperti bot mati.
        console.log(`Pesan dari chat ${msg.chat.id} (${msg.chat.type}) diabaikan: bukan TELEGRAM_OWNER_CHAT_ID.`);
        continue;
      }
      const foto = msgs.flatMap((m) => m.photo?.slice(-1) ?? []);
      const teks = msgs.map((m) => m.text ?? m.caption ?? "").find(Boolean) ?? "";
      const suara = msg.voice ?? msg.audio;
      if (!teks && foto.length === 0 && !suara) continue;

      lapor("telegram", "kerja", "memproses pesan");
      call("sendChatAction", { chat_id: msg.chat.id, action: "typing" }).catch(() => {});
      let reply: Balasan;
      try {
        const dibalas = msg.reply_to_message;
        reply = await onPesan({
          teks,
          foto: foto.length ? await Promise.all(foto.map((f) => unduh(f.file_id))) : undefined,
          suara: suara && { data: await unduh(suara.file_id), nama: msg.audio?.file_name ?? "suara.ogg" },
          kutipan: (dibalas?.text ?? dibalas?.caption) || undefined,
        });
      } catch (err) {
        console.error(err);
        reply = { teks: "Maaf, ada error. Coba lagi sebentar lagi." };
      }
      if (reply.gambar) call("sendChatAction", { chat_id: msg.chat.id, action: "upload_photo" }).catch(() => {});
      const kirim = reply.gambar ? kirimFoto(msg.chat.id, reply.gambar, reply.teks) : send(msg.chat.id, reply.teks);
      await kirim.catch((err: unknown) => console.error(err));
    }
  }
}
