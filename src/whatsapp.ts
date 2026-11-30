import { setTimeout as sleep } from "node:timers/promises";
import { DisconnectReason, downloadMediaMessage, jidNormalizedUser, type WAMessage, type WASocket } from "baileys";
import { getKv, setKv } from "./db.ts";
import { kirimPemilik } from "./kirim.ts";
import { jenisDokumenCV } from "./niat.ts";
import { lapor } from "./status.ts";
import { bukaSoket, jidNomor } from "./wa-soket.ts";

type Penangan = (pesan: import("./core.ts").Masukan) => Promise<import("./core.ts").Balasan>;

const JEDA_MIN_MS = 1500;
const JEDA_ACAK_MS = 1500;
const MAKS_TEKS = 3500;

let sock: WASocket | undefined;
let tersambung = false;
let sudahDiberitahu = false;
let tunda = 5_000;
let antrean: Promise<void> = Promise.resolve();

export function pemilik(msg: WAMessage): boolean {
  const nomor = jidNomor(process.env.WA_NOMOR_PEMILIK ?? "");
  const k = msg.key;
  const kandidat = [k.remoteJid, k.remoteJidAlt].filter((j): j is string => Boolean(j)).map(jidNormalizedUser);
  const lidTersimpan = getKv("wa_lid_pemilik");
  if (kandidat.includes(nomor)) {
    const lid = kandidat.find((j) => j.endsWith("@lid"));
    if (lid && lid !== lidTersimpan) setKv("wa_lid_pemilik", lid);
    return true;
  }
  return Boolean(lidTersimpan && kandidat.includes(lidTersimpan));
}

function kirim(jid: string, teks: string, gambar?: Uint8Array): Promise<void> {
  antrean = antrean.then(async () => {
    if (gambar) {
      await sleep(JEDA_MIN_MS + Math.random() * JEDA_ACAK_MS);
      await sock?.sendMessage(jid, { image: Buffer.from(gambar), caption: teks.slice(0, MAKS_TEKS) });
      return;
    }
    for (let i = 0; i < teks.length; i += MAKS_TEKS) {
      await sleep(JEDA_MIN_MS + Math.random() * JEDA_ACAK_MS);
      await sock?.sendMessage(jid, { text: teks.slice(i, i + MAKS_TEKS) });
    }
  });
  return antrean.catch((err: unknown) => console.error("wa kirim:", err));
}

async function terima(msg: WAMessage, penangan: Penangan): Promise<void> {
  if (msg.key.fromMe || !msg.message || !msg.key.remoteJid || !pemilik(msg)) return;
  const m = msg.message.documentWithCaptionMessage?.message ?? msg.message;
  const dokumen = m.documentMessage;
  const teks = m.conversation ?? m.extendedTextMessage?.text ?? m.imageMessage?.caption ?? dokumen?.caption ?? "";
  const jenis = dokumen && jenisDokumenCV(dokumen.mimetype ?? undefined, dokumen.fileName ?? undefined, teks);
  const konteks = (m.extendedTextMessage ?? m.audioMessage)?.contextInfo;
  const q = konteks?.quotedMessage;
  const kutipan = (q?.conversation ?? q?.extendedTextMessage?.text ?? q?.imageMessage?.caption) || undefined;
  const pengirimKutipan = konteks?.participant && jidNormalizedUser(konteks.participant);
  const dariBot = [sock?.user?.id, sock?.user?.lid].some((jid) => jid && jidNormalizedUser(jid) === pengirimKutipan);
  const gambarBalasan = dariBot && q?.imageMessage?.caption?.startsWith("🎨 ")
    ? () => downloadMediaMessage({ key: { remoteJid: msg.key.remoteJid, id: konteks?.stanzaId, fromMe: true }, message: q }, "buffer", {})
    : undefined;
  const foto = m.imageMessage ? new Uint8Array(await downloadMediaMessage(msg, "buffer", {})) : undefined;
  const suara = m.audioMessage ? new Uint8Array(await downloadMediaMessage(msg, "buffer", {})) : undefined;
  if (!teks && !foto && !suara && !jenis) return;
  lapor("whatsapp", "kerja", "memproses pesan");
  const balasan = await penangan({
    teks, foto: foto ? [foto] : undefined, suara: suara && { data: suara, nama: "suara.ogg" }, kutipan, gambarBalasan,
    dokumenCV: jenis && dokumen ? {
      jenis, ukuran: Number(dokumen.fileLength ?? 0), unduh: () => downloadMediaMessage({ ...msg, message: m }, "buffer", {}),
    } : undefined,
  });
  await kirim(msg.key.remoteJid, balasan.teks, balasan.gambar);
  lapor("whatsapp", "nganggur", "tersambung");
}

async function beritahu(teks: string): Promise<void> {
  await kirimPemilik(teks).catch((err: unknown) => console.error("wa beritahu:", err));
}

async function sambung(penangan: Penangan): Promise<void> {
  const hasil = await bukaSoket();
  sock = hasil.sock;
  if (!hasil.terdaftar) {
    lapor("whatsapp", "error", "belum dipasangkan");
    await beritahu("WhatsApp belum dipasangkan. Jalankan wa-pair di VPS (lihat README).");
    sock.end(undefined);
    return;
  }

  sock.ev.on("messages.upsert", ({ messages, type }) => {
    if (type !== "notify") return;
    for (const msg of messages) {
      terima(msg, penangan).catch((err: unknown) => {
        console.error("wa terima:", err);
        lapor("whatsapp", "error", "gagal memproses pesan");
      });
    }
  });

  sock.ev.on("connection.update", ({ connection, lastDisconnect }) => {
    if (connection === "open") {
      tersambung = true;
      tunda = 5_000;
      lapor("whatsapp", "nganggur", "tersambung");
      if (sudahDiberitahu) void beritahu("WhatsApp tersambung lagi.");
      sudahDiberitahu = false;
      return;
    }
    if (connection !== "close") return;
    tersambung = false;
    const kode = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
    if (kode === DisconnectReason.loggedOut) {
      lapor("whatsapp", "error", "logout");
      void beritahu("WhatsApp logout (perangkat dilepas atau nomor diblokir). Pasangkan ulang dengan wa-pair, lihat README.");
      return;
    }
    lapor("whatsapp", "error", `putus (${kode ?? "?"})`);
    if (!sudahDiberitahu && kode !== DisconnectReason.restartRequired) {
      sudahDiberitahu = true;
      void beritahu(`WhatsApp putus (${kode ?? "tanpa kode"}). Bot mencoba menyambung ulang.`);
    }
    setTimeout(() => void sambung(penangan).catch((err: unknown) => console.error("wa sambung:", err)), tunda);
    tunda = Math.min(tunda * 2, 5 * 60_000);
  });
}

export function mulaiWhatsApp(penangan: Penangan): void {
  if (!process.env.WA_NOMOR_PEMILIK) {
    lapor("whatsapp", "error", "WA_NOMOR_PEMILIK kosong");
    return;
  }
  sambung(penangan).catch((err: unknown) => {
    console.error("wa:", err);
    lapor("whatsapp", "error", "gagal tersambung");
  });
  setInterval(() => {
    if (tersambung) lapor("whatsapp", "nganggur", "tersambung");
  }, 60_000);
}
