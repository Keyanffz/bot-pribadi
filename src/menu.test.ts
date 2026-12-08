import assert from "node:assert/strict";
import { test } from "node:test";
import { pilihMenu } from "./menu.ts";

test("menu: kategori membuka papan, tombol jadi perintah, teks lain lewat", () => {
  const utama = pilihMenu("/menu");
  assert.ok(utama && "papan" in utama && utama.papan.flat().includes("⚙️ Bot"));
  const bot = pilihMenu("⚙️ Bot");
  assert.ok(bot && "papan" in bot && bot.papan.flat().includes("⬆️ Update TK FE"));
  assert.deepEqual(pilihMenu("⬆️ Update TK FE"), { perintah: "/update tk fe" });
  assert.deepEqual(pilihMenu("❓ Bantuan"), { perintah: "/bantuan" });
  for (const bukan of ["bensin 20rb", "constructor", "__proto__", "/rekap"]) assert.equal(pilihMenu(bukan), undefined, bukan);
});
