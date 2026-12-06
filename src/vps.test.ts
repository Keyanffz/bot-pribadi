import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.TELEGRAM_TOKEN ??= "uji";
process.env.TELEGRAM_OWNER_CHAT_ID ??= "1";
process.env.DB_PATH = join(tmpdir(), `uji-vps-${process.pid}.sqlite`);
const { parseNetDev, pangkas, trafik24Jam } = await import("./vps.ts");

const KEPALA = `Inter-|   Receive                                                |  Transmit
 face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed
`;
const antarmuka = (nama: string, masuk: number, keluar: number) => `${nama}: ${masuk} 1 0 0 0 0 0 0 ${keluar} 1 0 0 0 0 0 0\n`;

test("parse /proc/net/dev: jumlahkan antarmuka nyata saja", () => {
  const isi =
    KEPALA +
    antarmuka("    lo", 999, 999) +
    antarmuka("  eth0", 1000, 200) +
    antarmuka("  ens3", 30, 4) +
    antarmuka("docker0", 999, 999) +
    antarmuka("br-1a2b", 999, 999) +
    antarmuka("veth9f@if2", 999, 999) +
    antarmuka("virbr0", 999, 999);
  assert.deepEqual(parseNetDev(isi), { masuk: 1030, keluar: 204 });
  // Angka menempel ke titik dua saat counter sudah besar.
  assert.deepEqual(parseNetDev(`${KEPALA}  eth0:123456789012 1 0 0 0 0 0 0 5 1 0 0 0 0 0 0`), { masuk: 123456789012, keluar: 5 });
  assert.throws(() => parseNetDev(KEPALA + antarmuka("lo", 1, 1)));
});

const JAM = 3600_000;
const NOW = 100 * JAM;
const sampel = (jamLalu: number, masuk: number, keluar = masuk) => ({ t: NOW - jamLalu * JAM, masuk, keluar });

test("trafik 24 jam: selisih dari sampel tertua, jam sesuai umur data", () => {
  assert.equal(trafik24Jam([], sampel(0, 500)), undefined);
  assert.deepEqual(trafik24Jam([sampel(6, 100, 10), sampel(3, 300, 20)], sampel(0, 500, 70)), { masuk: 400, keluar: 60, jam: 6 });

  const sehari = Array.from({ length: 30 }, (_, i) => sampel(29.5 - i, i * 10));
  assert.equal(pangkas(sehari, NOW).length, 25);
  assert.deepEqual(trafik24Jam(sehari, sampel(0, 300)), { masuk: 250, keluar: 250, jam: 24 });
  assert.equal(trafik24Jam([sampel(40, 1)], sampel(0, 300)), undefined, "sampel basi tidak dipakai");
});

test("trafik 24 jam: reboot dihitung dari nol", () => {
  assert.deepEqual(trafik24Jam([sampel(3, 1000), sampel(2, 1500), sampel(1, 40)], sampel(0, 100)), { masuk: 600, keluar: 600, jam: 3 });
  assert.deepEqual(trafik24Jam([sampel(1, 1000)], sampel(0, 70)), { masuk: 70, keluar: 70, jam: 1 });
});
