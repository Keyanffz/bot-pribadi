import { mkdirSync } from "node:fs";
import { join } from "node:path";
import makeWASocket, { Browsers, fetchLatestBaileysVersion, useMultiFileAuthState, type WASocket } from "baileys";
import type { ILogger } from "baileys/lib/Utils/logger.js";

const diam: ILogger = {
  level: "silent",
  child: () => diam,
  trace: () => {},
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: (obj, msg) => console.error("wa:", msg ?? "", obj instanceof Error ? obj.message : ""),
};

export function folderAuth(): string {
  const dir = join(process.env.DATA_DIR || "data", "wa-auth");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

export async function bukaSoket(): Promise<{ sock: WASocket; terdaftar: boolean }> {
  const { state, saveCreds } = await useMultiFileAuthState(folderAuth());
  const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));
  const sock = makeWASocket({
    auth: state,
    version,
    logger: diam,
    browser: Browsers.ubuntu("Chrome"),
    markOnlineOnConnect: false,
    syncFullHistory: false,
    shouldIgnoreJid: (jid) => jid.endsWith("@g.us") || jid.endsWith("@broadcast") || jid.endsWith("@newsletter"),
  });
  sock.ev.on("creds.update", saveCreds);
  return { sock, terdaftar: Boolean(state.creds.registered) };
}

export const jidNomor = (nomor: string) => `${nomor.replace(/\D/g, "")}@s.whatsapp.net`;
