import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const SIMPAN_HARI = 7;

const dir = process.env.BACKUP_DIR || "data/backup";
const sumber: Record<string, string | undefined> = {
  bot: process.env.DB_PATH || "data/bot.sqlite",
  "9router": process.env.NINE_ROUTER_DB,
};

mkdirSync(dir, { recursive: true, mode: 0o700 });
const tanggal = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" });

for (const [nama, path] of Object.entries(sumber)) {
  if (!path) continue;
  const tujuan = join(dir, `${nama}-${tanggal}.sqlite`);
  rmSync(tujuan, { force: true });
  const db = new DatabaseSync(path, { readOnly: true });
  db.prepare("VACUUM INTO ?").run(tujuan);
  db.close();
  console.log(`backup ${nama} -> ${tujuan}`);
}

const batas = new Date(Date.now() - (SIMPAN_HARI - 1) * 86_400_000).toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" });
for (const file of readdirSync(dir)) {
  const m = /-(\d{4}-\d{2}-\d{2})\.sqlite$/.exec(file);
  if (m?.[1] && m[1] < batas) {
    rmSync(join(dir, file));
    console.log(`hapus ${file}`);
  }
}
