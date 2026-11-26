import assert from "node:assert/strict";
import { test } from "node:test";
import { slotKosong } from "./slot.ts";

const J = 3600_000;
const jam = (h: number) => h * J;
const r = (a: number, b: number) => ({ mulai: jam(a), selesai: jam(b) });
const MENIT_30 = J / 2;

test("tanpa acara, seluruh rentang kosong", () => {
  assert.deepEqual(slotKosong([], r(7, 22), MENIT_30), [r(7, 22)]);
});

test("acara di tengah memotong rentang", () => {
  assert.deepEqual(slotKosong([r(10, 12), r(14, 15)], r(7, 22), MENIT_30), [r(7, 10), r(12, 14), r(15, 22)]);
});

test("acara tumpang tindih dan tidak urut digabung", () => {
  assert.deepEqual(slotKosong([r(13, 15), r(9, 11), r(10, 12)], r(7, 22), MENIT_30), [r(7, 9), r(12, 13), r(15, 22)]);
});

test("acara di luar rentang dipotong, celah di bawah minimal dibuang, tepat minimal dipakai", () => {
  const sibuk = [r(6, 8), { mulai: jam(8) + J / 4, selesai: jam(21) }, r(21.5, 23)];
  assert.deepEqual(slotKosong(sibuk, r(7, 22), MENIT_30), [r(21, 21.5)]);
});

test("acara menutupi semua", () => {
  assert.deepEqual(slotKosong([r(0, 24)], r(7, 22), MENIT_30), []);
});
