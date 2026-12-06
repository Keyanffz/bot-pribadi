import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { config } from "./config.ts";

mkdirSync(dirname(config.dbPath), { recursive: true });

export const db = new DatabaseSync(config.dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS kv (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS chat_history (
    id INTEGER PRIMARY KEY,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS transaksi (
    id INTEGER PRIMARY KEY,
    jenis TEXT NOT NULL CHECK (jenis IN ('masuk', 'keluar')),
    jumlah INTEGER NOT NULL CHECK (jumlah > 0),
    kategori TEXT NOT NULL,
    keterangan TEXT NOT NULL,
    sumber TEXT NOT NULL CHECK (sumber IN ('parser', 'ai')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS bot_status (
    nama TEXT PRIMARY KEY,
    keadaan TEXT NOT NULL CHECK (keadaan IN ('kerja', 'nganggur', 'error')),
    aktivitas TEXT NOT NULL DEFAULT '',
    dilaporkan_ms INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS logbook_catatan (
    id INTEGER PRIMARY KEY,
    tanggal TEXT NOT NULL,
    teks TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS logbook_foto (
    id INTEGER PRIMARY KEY,
    tanggal TEXT NOT NULL,
    path TEXT NOT NULL,
    keterangan TEXT NOT NULL DEFAULT '',
    drive_link TEXT
  );
  CREATE TABLE IF NOT EXISTS logbook_jejak (
    tanggal TEXT PRIMARY KEY,
    sumber TEXT NOT NULL CHECK (sumber IN ('laptop', 'github')),
    data TEXT NOT NULL,
    diterima_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS logbook_draft (
    tanggal TEXT PRIMARY KEY,
    isi TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('draft', 'ditulis')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS radar_item (
    url TEXT PRIMARY KEY,
    judul TEXT NOT NULL,
    sumber TEXT NOT NULL,
    kategori TEXT,
    skor INTEGER,
    curiga INTEGER NOT NULL DEFAULT 0,
    alasan TEXT,
    ditemukan_ms INTEGER NOT NULL,
    dinilai_ms INTEGER,
    dikirim_ms INTEGER
  );
  CREATE TABLE IF NOT EXISTS token_pakai (
    id INTEGER PRIMARY KEY,
    waktu TEXT NOT NULL,
    modul TEXT NOT NULL,
    model TEXT NOT NULL,
    token INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS token_pakai_waktu ON token_pakai (waktu);
  CREATE TABLE IF NOT EXISTS absen_riwayat (
    tanggal TEXT NOT NULL,
    jenis TEXT NOT NULL,
    id TEXT NOT NULL,
    matkul TEXT NOT NULL,
    mulai INTEGER,
    dibuka_menit INTEGER,
    tahu INTEGER NOT NULL DEFAULT 0,
    ingat INTEGER NOT NULL DEFAULT 0,
    oto INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (tanggal, jenis, id)
  );
  CREATE TABLE IF NOT EXISTS loker_dilihat (
    slug TEXT PRIMARY KEY,
    dilihat_ms INTEGER NOT NULL
  );
`);

// Kolom tambahan untuk DB lama (CREATE TABLE IF NOT EXISTS tidak menambah kolom).
if (!db.prepare("PRAGMA table_info(radar_item)").all().some((k) => k.name === "topik")) {
  db.exec("ALTER TABLE radar_item ADD COLUMN topik TEXT");
}

const kvGet = db.prepare("SELECT value FROM kv WHERE key = ?");
const kvSet = db.prepare(
  "INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
);

export function getKv(key: string): string | undefined {
  const row = kvGet.get(key);
  return typeof row?.value === "string" ? row.value : undefined;
}

export function setKv(key: string, value: string): void {
  kvSet.run(key, value);
}
