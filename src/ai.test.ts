import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.TELEGRAM_TOKEN ??= "uji";
process.env.TELEGRAM_OWNER_CHAT_ID ??= "1";
process.env.DB_PATH = join(tmpdir(), `uji-ai-${process.pid}.sqlite`);
const { jsonAman } = await import("./ai.ts");

test("potongan emoji tidak jadi surrogate rusak di body ke 9router", () => {
  const separuh = "🤖 absen".slice(0, 1);
  // JSON.stringify biasa meloloskan separuh surrogate; inilah yang ditolak Codex dengan 400.
  assert.match(JSON.stringify({ c: separuh }), /\\ud83e/i);
  const aman = jsonAman({ c: separuh, d: [`x${separuh}`] });
  assert.doesNotMatch(aman, /\\ud8/i);
  assert.deepEqual(JSON.parse(aman), { c: "�", d: ["x�"] });
  assert.equal(jsonAman({ c: "🤖 ok", n: 1 }), JSON.stringify({ c: "🤖 ok", n: 1 }), "emoji utuh tidak berubah");
});
