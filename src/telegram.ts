import { setTimeout as sleep } from "node:timers/promises";
import { config } from "./config.ts";
import type { Balasan, Masukan } from "./core.ts";
import { getKv, setKv } from "./db.ts";
import type { Tombol } from "./kirim.ts";
import { jenisDokumenCV } from "./niat.ts";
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
    document?: { file_id: string; file_name?: string; mime_type?: string; file_size?: number };
    reply_to_message?: { from?: { id: number }; text?: string; caption?: string; photo?: { file_id: string }[] };
  };
  callback_query?: { id: string; data?: string; from: { id: number }; message?: { message_id: number; chat: { id: number; type: string } } };
};

type Msg = NonNullable<Update["message"]>;
type Callback = NonNullable<Update["callback_query"]>;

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

const papanInline = (tombol: Tombol[] | Tombol[][]) => ({
  inline_keyboard: tombol.map((b) => (Array.isArray(b) ? b : [b]).map((t) => ({ text: t.teks, callback_data: t.data }))),
});

// Mengembalikan id pesan terakhir (yang membawa tombol).
export async function send(chatId: number, text: string, tombol?: Tombol[] | Tombol[][]): Promise<number | undefined> {
  let id: number | undefined;
  for (let i = 0; i < text.length; i += MAX_TEXT) {
    const akhir = i + MAX_TEXT >= text.length;
    const reply_markup = akhir && tombol?.length ? papanInline(tombol) : undefined;
    id = (await call<{ message_id: number }>("sendMessage", { chat_id: chatId, text: text.slice(i, i + MAX_TEXT), reply_markup })).message_id;
  }
  return id;
}

// Pesan menu /start yang belum dipilih. Kalau Key malah mengirim pesan lain, menu itu dihapus.
let menuTerbuka: { chatId: number; id: number } | undefined;

async function tutupMenu(): Promise<void> {
  const m = menuTerbuka;
  menuTerbuka = undefined;
  if (!m) return;
  // Bot hanya bisa menghapus pesannya sendiri sampai 48 jam; lebih tua dari itu, tombolnya saja yang dicabut.
  await call("deleteMessage", { chat_id: m.chatId, message_id: m.id }).catch(() =>
    call("editMessageReplyMarkup", { chat_id: m.chatId, message_id: m.id, reply_markup: { inline_keyboard: [] } }).catch(() => {}),
  );
}

// Papan tombol lama (reply keyboard di bawah kolom ketik) dari versi menu sebelumnya.
export async function hapusPapan(chatId: number, text: string): Promise<void> {
  await call("sendMessage", { chat_id: chatId, text, reply_markup: { remove_keyboard: true } });
}

// teks = tombol sekali pakai (dicabut lalu hasilnya dikirim); edit = ganti isi pesan bertombol itu (pindah menu);
// pilih = pesan menu langsung diganti teks pilihan tanpa tombol, lalu jalan() (kalau ada) dikerjakan dan hasilnya jadi pesan baru.
export type HasilTombol = string | { edit: { teks: string; tombol: Tombol[][] } } | { pilih: string; jalan?: () => Promise<Balasan> };

// Hanya pemilik di chat pribadinya yang boleh menekan tombol; yang lain diabaikan tanpa jawaban.
async function tanganiTombol(cb: Callback, onTombol: (data: string) => Promise<HasilTombol | undefined>): Promise<void> {
  const chat = cb.message?.chat;
  if (cb.from.id !== config.ownerChatId || chat?.type !== "private" || chat.id !== config.ownerChatId) return;
  await call("answerCallbackQuery", { callback_query_id: cb.id }).catch(() => {});
  const hasil = cb.data ? await onTombol(cb.data) : undefined;
  if (hasil === undefined) return;
  if (typeof hasil !== "string") {
    if ("edit" in hasil) {
      const { teks, tombol } = hasil.edit;
      // "message is not modified" kalau tombol yang sama ditekan dua kali: aman diabaikan.
      await call("editMessageText", { chat_id: chat.id, message_id: cb.message?.message_id, text: teks, reply_markup: papanInline(tombol) }).catch(() => {});
      return;
    }
    if (menuTerbuka?.id === cb.message?.message_id) menuTerbuka = undefined;
    await call("editMessageText", { chat_id: chat.id, message_id: cb.message?.message_id, text: hasil.pilih, reply_markup: { inline_keyboard: [] } }).catch(() => {});
    if (!hasil.jalan) return;
    call("sendChatAction", { chat_id: chat.id, action: "typing" }).catch(() => {});
    try {
      const b = await hasil.jalan();
      await (b.gambar ? kirimFoto(chat.id, b.gambar, b.teks) : send(chat.id, b.teks, b.tombol));
    } catch (err) {
      console.error(err);
    }
    return;
  }
  // Tombol dicabut dulu supaya tidak ditekan dua kali, lalu hasilnya dikirim sebagai pesan baru.
  await call("editMessageReplyMarkup", { chat_id: chat.id, message_id: cb.message?.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
  await send(chat.id, hasil).catch((err: unknown) => console.error(err));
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

export function idGambarBalasan(dibalas: Msg["reply_to_message"]): string | undefined {
  const botId = Number(config.telegramToken.split(":")[0]);
  if (dibalas?.from?.id === botId && dibalas?.caption?.startsWith("🎨 ")) return dibalas.photo?.at(-1)?.file_id;
}

export async function pasangDaftarPerintah(commands: { command: string; description: string }[]): Promise<void> {
  await call("setMyCommands", { commands });
}

export async function poll(onPesan: (pesan: Masukan) => Promise<Balasan>, onTombol: (data: string) => Promise<HasilTombol | undefined>): Promise<never> {
  let offset = Number(getKv("telegram_offset") ?? 0);
  for (;;) {
    lapor("telegram", "nganggur", "menunggu pesan");
    let updates: Update[];
    try {
      updates = await call<Update[]>("getUpdates", { offset, timeout: 50, allowed_updates: ["message", "callback_query"] }, 65_000);
      // Foto album kadang terbagi ke dua putaran getUpdates: tunggu sebentar dan ambil sisanya.
      const akhir = updates.at(-1);
      if (akhir?.message?.media_group_id) {
        await sleep(1_500);
        const sisa = await call<Update[]>("getUpdates", { offset: akhir.update_id + 1, timeout: 0, allowed_updates: ["message", "callback_query"] });
        updates.push(...sisa);
      }
    } catch (err) {
      console.error(err);
      lapor("telegram", "error", "gagal mengambil pesan");
      await sleep(5_000);
      continue;
    }
    for (const u of updates) {
      if (u.callback_query) await tanganiTombol(u.callback_query, onTombol).catch((err: unknown) => console.error(err));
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
      const dokumen = msg.document;
      const jenis = dokumen && jenisDokumenCV(dokumen.mime_type, dokumen.file_name, teks);
      if (!teks && foto.length === 0 && !suara && !jenis) continue;

      await tutupMenu();
      lapor("telegram", "kerja", "memproses pesan");
      call("sendChatAction", { chat_id: msg.chat.id, action: "typing" }).catch(() => {});
      let reply: Balasan;
      try {
        const dibalas = msg.reply_to_message;
        const gambarId = idGambarBalasan(dibalas);
        reply = await onPesan({
          teks,
          foto: foto.length ? await Promise.all(foto.map((f) => unduh(f.file_id))) : undefined,
          suara: suara && { data: await unduh(suara.file_id), nama: msg.audio?.file_name ?? "suara.ogg" },
          kutipan: (dibalas?.text ?? dibalas?.caption) || undefined,
          gambarBalasan: gambarId ? () => unduh(gambarId) : undefined,
          dokumenCV: jenis && dokumen ? { jenis, ukuran: dokumen.file_size, unduh: () => unduh(dokumen.file_id) } : undefined,
        });
      } catch (err) {
        console.error(err);
        reply = { teks: "Maaf, ada error. Coba lagi sebentar lagi." };
      }
      if (reply.gambar) call("sendChatAction", { chat_id: msg.chat.id, action: "upload_photo" }).catch(() => {});
      try {
        if (reply.gambar) await kirimFoto(msg.chat.id, reply.gambar, reply.teks);
        else {
          const id = await send(msg.chat.id, reply.teks, reply.tombol);
          if (reply.menu && id) menuTerbuka = { chatId: msg.chat.id, id };
        }
      } catch (err) {
        console.error(err);
      }
    }
  }
}
