import assert from "node:assert/strict";
import { test } from "node:test";
import { bandingkan, dariApi } from "./radar-openrouter.ts";

const snapshot = (models: [string, string, string][]) =>
  dariApi({ data: models.map(([id, prompt, completion]) => ({ id, name: id.toUpperCase(), pricing: { prompt, completion } })) });

test("model gratis baru dan turun harga terdeteksi dari dua snapshot", () => {
  const lama = snapshot([
    ["a/lama-gratis:free", "0", "0"],
    ["b/berbayar", "0.000002", "0.000008"],
    ["c/jadi-gratis", "0.000001", "0.000002"],
    ["d/turun", "0.000003", "0.000015"],
    ["e/naik", "0.000001", "0.000001"],
  ]);
  const baru = snapshot([
    ["a/lama-gratis:free", "0", "0"],
    ["b/berbayar", "0.000002", "0.000008"],
    ["c/jadi-gratis", "0", "0"],
    ["d/turun", "0.000001", "0.000015"],
    ["e/naik", "0.000002", "0.000001"],
    ["f/baru-gratis:free", "0", "0"],
    ["g/baru-berbayar", "0.000001", "0.000001"],
  ]);

  const p = bandingkan(lama, baru);
  assert.deepEqual(p.gratisBaru.map((m) => m.id), ["c/jadi-gratis", "f/baru-gratis:free"]);
  assert.deepEqual(p.turunHarga.map((t) => t.model.id), ["d/turun"]);
  assert.equal(p.turunHarga[0]?.dari.prompt, 0.000003);
});

test("data API rusak tidak membuat crash", () => {
  assert.deepEqual(dariApi(null), []);
  assert.deepEqual(dariApi({ data: [{ id: "x", pricing: { prompt: "abc", completion: "0" } }, { name: "tanpa id" }] }), []);
  assert.equal(snapshot([["x", "-1", "0"]]).length, 1);
});
