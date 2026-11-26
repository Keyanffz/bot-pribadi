import { homedir } from "node:os";
import { join } from "node:path";

function need(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} belum diisi di .env`);
  return value;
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
  radar: "gemini/gemini-2.5-flash-lite",
};

export const config = {
  telegramToken: need("TELEGRAM_TOKEN"),
  ownerChatId: Number(need("TELEGRAM_OWNER_CHAT_ID")),
  aiBaseUrl: process.env.AI_BASE_URL || "http://127.0.0.1:20128/v1",
  aiModel: process.env.AI_MODEL || "gemini/gemini-2.5-flash",
  dbPath: process.env.DB_PATH || "data/bot.sqlite",
  dataDir: process.env.DATA_DIR || "data",
  nineRouterDb: process.env.NINE_ROUTER_DB || join(homedir(), ".9router/db/data.sqlite"),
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
