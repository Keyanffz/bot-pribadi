import assert from "node:assert/strict";
import { test } from "node:test";

process.env.TELEGRAM_TOKEN ??= "uji";
process.env.TELEGRAM_OWNER_CHAT_ID ??= "1";
const { kelompokkan } = await import("./telegram.ts");

const chat = { id: 1, type: "private" };
const foto = (id: number, grup?: string, caption?: string) => ({
  update_id: id,
  message: { chat, photo: [{ file_id: `f${id}` }], media_group_id: grup, caption },
});

test("foto satu album digabung, pesan lain tetap terpisah", () => {
  const g = kelompokkan([
    { update_id: 1, message: { chat, text: "halo" } },
    foto(2, "A", "rapat dosen"),
    foto(3, "A"),
    foto(4, "A"),
    foto(5, "B"),
    foto(6),
  ]);
  assert.deepEqual(g.map((x) => [x.updateId, x.msgs.length]), [[1, 1], [4, 3], [5, 1], [6, 1]]);
});
