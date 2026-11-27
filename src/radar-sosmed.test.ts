import assert from "node:assert/strict";
import { test } from "node:test";

process.env.TELEGRAM_TOKEN ??= "uji";
process.env.TELEGRAM_OWNER_CHAT_ID ??= "1";
const { keItem, waktuStatusX } = await import("./radar-sosmed.ts");

test("postingan X/Threads jadi item, link dibersihkan, lama & kembar dibuang", () => {
  const sejak = Date.parse("2026-11-27T00:00:00Z");
  const hasil = keItem(
    [
      { href: "https://x.com/budi/status/123/photo/1?s=20", waktu: "2026-11-28T01:00:00Z", teks: "Promo  ChatGPT\nPlus 50%" },
      { href: "https://x.com/budi/status/123", waktu: "2026-11-28T01:00:00Z", teks: "kembar" },
      { href: "https://x.com/lama/status/9", waktu: "2025-01-01T00:00:00Z", teks: "lama" },
      { href: "", waktu: "2026-11-28T01:00:00Z", teks: "iklan tanpa link" },
    ],
    "X",
    sejak,
  );
  assert.deepEqual(hasil, [
    { url: "https://x.com/budi/status/123", judul: "Promo ChatGPT Plus 50%", sumber: "@budi (X)", cuplikan: "Promo ChatGPT Plus 50%" },
  ]);
  const id = "1994500000000000000";
  assert.equal(new Date(waktuStatusX(id)).toISOString(), "2025-11-28T20:13:50.675Z");
  const x = keItem([{ href: `https://x.com/kevin/status/${id}`, waktu: "", teks: "gratis" }], "X", Date.parse("2025-11-28T00:00:00Z"));
  assert.equal(x[0]?.sumber, "@kevin (X)");
  const kepala = keItem(
    [{ href: `https://x.com/lkzxst/status/${id}`, waktu: "", teks: "kevinLam\n@lkzxst\n18j\nChatGPT Team gratis" }],
    "X",
    0,
  );
  assert.equal(kepala[0]?.judul, "ChatGPT Team gratis");
  const th = keItem([{ href: "https://www.threads.com/@ani/post/Q", waktu: "2026-11-28T02:00:00Z", teks: "ani\n11 jam\nPromo Gemini" }], "Threads", 0);
  assert.equal(th[0]?.judul, "Promo Gemini");
  const t = keItem([{ href: "https://www.threads.com/@ani/post/AbC", waktu: "2026-11-28T02:00:00Z", teks: "gemini gratis" }], "Threads", sejak);
  assert.equal(t[0]?.sumber, "@ani (Threads)");
});
