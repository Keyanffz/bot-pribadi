import { complete, type ChatMessage } from "./ai.ts";
import { db } from "./db.ts";

// Model lewat 9router bisa membawa prompt bawaan agen coding, jadi peran dan format ditulis tegas.
const SYSTEM = `Kamu asisten pribadi Key (mahasiswa) lewat chat Telegram. Bantu urusan apa saja: kuliah, kerja, keuangan, jadwal, hal sehari-hari, juga coding.
Jawab singkat, santai, dalam bahasa Indonesia kecuali diminta bahasa lain.
Tulis teks biasa: jangan pakai Markdown (tanpa **, #, atau tabel).
Catatan uang, jadwal kalender, dan logbook diurus bot sendiri. Kalau Key ingin mencatat acara, sarankan format seperti "tambah rapat Kamis jam 10".`;

const tanpaMarkdown = (s: string) => s.replace(/\*\*(.+?)\*\*/g, "$1").replace(/^#{1,6}\s+/gm, "");
const HISTORY_LIMIT = 20;

const recent = db.prepare(
  "SELECT role, content FROM (SELECT id, role, content FROM chat_history ORDER BY id DESC LIMIT ?) ORDER BY id",
);
const insert = db.prepare("INSERT INTO chat_history (role, content) VALUES (?, ?)");

export async function chat(text: string): Promise<string> {
  const history: ChatMessage[] = recent.all(HISTORY_LIMIT).map((row) => ({
    role: row.role === "assistant" ? "assistant" : "user",
    content: String(row.content),
  }));
  const reply = tanpaMarkdown(await complete("chat", [
    { role: "system", content: SYSTEM },
    ...history,
    { role: "user", content: text },
  ], "membalas chat"));
  insert.run("user", text);
  insert.run("assistant", reply);
  return reply;
}
