// Dipanggil hook SessionStart Claude Code di laptop (di background). Sekali per hari.
// Config: ~/.config/bot-pribadi/jejak.env (JEJAK_TOKEN, opsional VPS_HOST, BOT_PORT, AKAR_REPO, VAULT).
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { kumpulJejak } from "../src/jejak-kumpul.ts";

const HOME = homedir();
const configFile = join(HOME, ".config/bot-pribadi/jejak.env");
if (existsSync(configFile)) process.loadEnvFile(configFile);

const token = process.env.JEJAK_TOKEN;
const host = process.env.VPS_HOST || "keyens@38.9.47.250";
const port = process.env.BOT_PORT || "20130";
const paksa = process.argv.includes("--paksa");
const cetak = process.argv.includes("--cetak");

const tanggalWIB = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);
const hariIni = tanggalWIB(Date.now());
const kemarin = tanggalWIB(Date.now() - 86_400_000);

const cacheDir = join(HOME, ".cache/bot-pribadi");
const penanda = join(cacheDir, `jejak-${hariIni}.done`);
if (!paksa && !cetak && existsSync(penanda)) process.exit(0);

const email = execFileSync("git", ["config", "user.email"], { encoding: "utf8" }).trim();
const jejak = kumpulJejak({
  tanggal: kemarin,
  akarRepo: process.env.AKAR_REPO || join(HOME, "Documents/Udinus/Semester 5"),
  vault: process.env.VAULT || join(HOME, "Documents/Second Brain"),
  proyekClaude: join(HOME, ".claude/projects"),
  email,
});
const body = JSON.stringify(jejak);

if (cetak) {
  console.log(JSON.stringify(jejak, null, 2));
  process.exit(0);
}
if (!token) {
  console.error(`JEJAK_TOKEN belum ada di ${configFile}`);
  process.exit(1);
}

const permintaan =
  `POST /jejak HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer ${token}\r\n` +
  `Content-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`;

const ssh = spawn("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "-W", `127.0.0.1:${port}`, host], {
  stdio: ["pipe", "pipe", "inherit"],
});
let jawaban = "";
ssh.stdout.on("data", (d: Buffer) => (jawaban += d.toString()));
ssh.stdin.end(permintaan);
const batas = setTimeout(() => ssh.kill(), 60_000);
ssh.on("close", () => {
  clearTimeout(batas);
  const status = /^HTTP\/1\.1 (\d{3})/.exec(jawaban)?.[1];
  if (status === "200") {
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(penanda, new Date().toISOString());
    console.log(`jejak ${kemarin} terkirim`);
  } else {
    console.error(`gagal mengirim jejak (${status ?? "tanpa jawaban"})`);
    process.exit(1);
  }
});
