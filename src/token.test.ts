import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.TELEGRAM_TOKEN ??= "uji";
process.env.TELEGRAM_OWNER_CHAT_ID ??= "1";
process.env.DB_PATH = join(tmpdir(), `uji-token-${process.pid}.sqlite`);
const { catatToken, tokenHariIni, dataToken } = await import("./token.ts");

test("token dicatat per modul walau API key sama", () => {
  catatToken("chat", "gpt-6.1-terra", 2498);
  catatToken("chat", "gpt-6.1-terra", 100);
  catatToken("logbook", "gpt-6.2-sol", 500);
  assert.equal(tokenHariIni("chat"), 2598);
  assert.equal(tokenHariIni("logbook"), 500);
  assert.equal(tokenHariIni("radar"), 0);
  assert.equal(dataToken().harian.at(-1)?.token, 3098);
});
