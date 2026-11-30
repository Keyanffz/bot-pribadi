import assert from "node:assert/strict";
import { test } from "node:test";

process.env.TELEGRAM_TOKEN ??= "uji";
process.env.TELEGRAM_OWNER_CHAT_ID ??= "1";
process.env.AI_KEY_GAMBAR ??= "uji";
process.env.AI_KEY_CHAT = "uji";
process.env.DB_PATH = ":memory:";
const { susunPromptEdit } = await import("./ai.ts");

const aturan = susunPromptEdit("ganti background jadi hijau");

test("instruksi Key dikirim utuh di akhir prompt", () => {
  assert.ok(aturan.endsWith("INSTRUCTION: ganti background jadi hijau"), aturan);
});

test("aturan menahan perubahan yang tidak diminta", () => {
  for (const frasa of [
    "The instruction is the only thing that may change",
    "Preserve the source medium and visual style",
    "never write it into the image",
    "do not make the subject more covered",
    "Do not crop, zoom, reframe",
  ])
    assert.ok(aturan.includes(frasa), frasa);
});

test("spasi instruksi dirapikan", () => {
  assert.ok(susunPromptEdit("  ubah jadi malam  ").endsWith("INSTRUCTION: ubah jadi malam"));
});

test("revisi lewat reply memakai gambar yang dibalas", async (t) => {
  const { handlePesan } = await import("./core.ts");
  const png = Buffer.from("89504e470d0a1a0a", "hex");
  const fetchTiruan = t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
    const payload = JSON.parse(String(init?.body));
    assert.equal(payload.image, `data:image/png;base64,${png.toString("base64")}`);
    assert.match(payload.prompt, /INSTRUCTION: yang ini lebih cerah$/);
    return Response.json({ data: [{ b64_json: png.toString("base64") }] });
  });
  const pesan = { kutipan: "🎨 kucing", gambarBalasan: async () => png };
  const balasan = await handlePesan({ ...pesan, teks: "yang ini lebih cerah" });
  assert.deepEqual(balasan.gambar, png);
  assert.match((await handlePesan({ ...pesan, teks: "/bantuan" })).teks, /revisi gambar bot/);
  assert.equal(fetchTiruan.mock.callCount(), 1);
});

test("revisi lewat cerita tetap mengedit gambar yang dibalas", async (t) => {
  const { handlePesan } = await import("./core.ts");
  const png = Buffer.from("89504e470d0a1a0a", "hex");
  const mock = t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    const payload = JSON.parse(String(init?.body));
    if (url.endsWith("/chat/completions")) {
      assert.equal(JSON.parse(payload.messages.at(-1).content).gambarBotDibalas, true);
      return Response.json({ choices: [{ message: { content: "PERINTAH: /gambar Ganti latarnya jadi hijau, pertahankan kucingnya." } }] });
    }
    assert.equal(payload.image, `data:image/png;base64,${png.toString("base64")}`);
    assert.match(payload.prompt, /INSTRUCTION: Ganti latarnya jadi hijau, pertahankan kucingnya\.$/);
    return Response.json({ data: [{ b64_json: png.toString("base64") }] });
  });
  const balasan = await handlePesan({
    teks: "Aku mau pakai gambar ini buat poster kampus. Warna acaranya hijau, jadi latarnya disamakan aja ya. Kucingnya tetap.",
    kutipan: "🎨 kucing",
    gambarBalasan: async () => png,
  });
  assert.deepEqual(balasan.gambar, png);
  assert.equal(mock.mock.callCount(), 2);
});
