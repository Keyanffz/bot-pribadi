
function need(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} belum diisi di .env`);
  return value;
}

// Chat ID salah (mis. token tertempel di sini) membuat semua pesan diabaikan tanpa error, jadi gagal start saja.
function chatId(name: string): number {
  const value = need(name).trim();
  if (!/^-?\d+$/.test(value)) throw new Error(`${name} harus berupa angka chat ID Telegram`);
  return Number(value);
}

const BATAS_TOKEN_BAWAAN: Record<string, number> = {
  chat: 200_000,
  keuangan: 50_000,
  jadwal: 50_000,
  brief: 0,
  logbook: 100_000,
  radar: 150_000,
  loker: 100_000,
};

const MODEL_BAWAAN: Record<string, string> = {
  radar: "gpt",
  suara: "cx/transcribe",
  gambar: "cx/gpt-image-2",
};

export const config = {
  telegramToken: need("TELEGRAM_TOKEN"),
  ownerChatId: chatId("TELEGRAM_OWNER_CHAT_ID"),
  aiBaseUrl: process.env.AI_BASE_URL || "http://127.0.0.1:20128/v1",
  aiModel: process.env.AI_MODEL || "gpt",
  dbPath: process.env.DB_PATH || "data/bot.sqlite",
  dataDir: process.env.DATA_DIR || "data",
  httpPort: Number(process.env.HTTP_PORT || 20130),
};

export const MODUL = Object.keys(BATAS_TOKEN_BAWAAN);

// Bot untuk orang lain = instance kedua dari kode ini dengan env sendiri: nama di prompt dan sapaan,
// dan FITUR_SERVER=0 menyembunyikan /server serta aksi TK (VPS dan TK milik Key).
export const NAMA_PEMILIK = process.env.NAMA_PEMILIK || "Key";
export const FITUR_SERVER = process.env.FITUR_SERVER !== "0";

// setel.ts memasang pengait ini supaya pengaturan dari chat (/setel) menimpa .env. Lewat pengait,
// bukan import, karena setel.ts butuh db.ts yang butuh config.ts.
let timpa: (nama: string) => string | undefined = () => undefined;
export function pasangTimpa(fn: typeof timpa): void {
  timpa = fn;
}
const env = (nama: string) => timpa(nama) ?? process.env[nama];

// Tiap modul boleh ke penyedia lain (mis. radar ke model gratis): AI_BASE_URL_<MODUL>, AI_KEY_<MODUL>, AI_MODEL_<MODUL>.
export function aiKey(modul: string): string {
  return need(`AI_KEY_${modul.toUpperCase()}`);
}

export function aiBaseUrl(modul: string): string {
  return process.env[`AI_BASE_URL_${modul.toUpperCase()}`] || config.aiBaseUrl;
}

// Model penalaran (combo gpt) menghitung token "berpikir" ke pemakaian; "low" jauh lebih hemat.
// Kosongkan (AI_REASONING_<MODUL>=) untuk penyedia yang menolak parameter reasoning_effort.
export function aiReasoning(modul: string): string {
  return env(`AI_REASONING_${modul.toUpperCase()}`) ?? env("AI_REASONING") ?? "low";
}

export function aiModel(modul: string): string {
  return env(`AI_MODEL_${modul.toUpperCase()}`) || MODEL_BAWAAN[modul] || env("AI_MODEL") || config.aiModel;
}

export function batasToken(modul: string): number {
  const nilai = env(`BATAS_TOKEN_${modul.toUpperCase()}`);
  return nilai ? Number(nilai) : (BATAS_TOKEN_BAWAAN[modul] ?? 0);
}
