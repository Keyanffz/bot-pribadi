import assert from "node:assert/strict";
import { test } from "node:test";

process.env.TELEGRAM_TOKEN ??= "uji";
process.env.TELEGRAM_OWNER_CHAT_ID ??= "1";
process.env.AI_KEY_GAMBAR ??= "uji";
const { susunPromptEdit } = await import("./ai.ts");

const aturan = susunPromptEdit("ganti background jadi hijau");

test("instruksi Key dikirim utuh di akhir prompt", () => {
  assert.ok(aturan.endsWith("INSTRUCTION: ganti background jadi hijau"), aturan);
});

test("aturan menahan perubahan yang tidak diminta", () => {
  for (const frasa of [
    "The instruction is the only thing that may change",
    "Keep it a photo, not an illustration",
    "never write it into the image",
    "do not make the subject more covered",
    "Do not crop, zoom, reframe",
  ])
    assert.ok(aturan.includes(frasa), frasa);
});

test("spasi instruksi dirapikan", () => {
  assert.ok(susunPromptEdit("  ubah jadi malam  ").endsWith("INSTRUCTION: ubah jadi malam"));
});
