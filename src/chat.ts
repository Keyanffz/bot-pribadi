import { complete, type ChatMessage } from "./ai.ts";
import { db } from "./db.ts";

const SYSTEM = "Kamu asisten pribadi. Jawab singkat dan jelas dalam bahasa Indonesia, kecuali diminta bahasa lain.";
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
  const reply = await complete("chat", [
    { role: "system", content: SYSTEM },
    ...history,
    { role: "user", content: text },
  ], "membalas chat");
  insert.run("user", text);
  insert.run("assistant", reply);
  return reply;
}
