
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
};

const MODEL_BAWAAN: Record<string, string> = {
  radar: "gpt",
  suara: "cx/transcribe",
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

export function aiKey(modul: string): string {
  return need(`AI_KEY_${modul.toUpperCase()}`);
}

export function aiModel(modul: string): string {
  return process.env[`AI_MODEL_${modul.toUpperCase()}`] || MODEL_BAWAAN[modul] || config.aiModel;
}

export function batasToken(modul: string): number {
  const env = process.env[`BATAS_TOKEN_${modul.toUpperCase()}`];
  return env ? Number(env) : (BATAS_TOKEN_BAWAAN[modul] ?? 0);
}
