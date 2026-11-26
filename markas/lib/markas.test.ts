import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { rakitanBot, tujuanBot, warnaLayar, type SnapshotBot } from "./markas";

function namaTitik(): string[] {
  const b = readFileSync("public/models/gedung.glb");
  const json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as { nodes: { name: string }[] };
  const titik = json.nodes.map((n) => n.name).filter((n) => /^(seat|rest|stand|door|wp)_/.test(n));
  // siapkan() di dunia.ts menurunkan seat_tamu_N dari kursi_tamu_N saat runtime.
  const tamu = json.nodes.map((n) => n.name).filter((n) => /^kursi_tamu_\d$/.test(n)).map((n) => n.replace("kursi_", "seat_"));
  return [...titik, ...tamu];
}

const names = namaTitik();
const bot = (nama: string, keadaan: SnapshotBot["keadaan"], extra: Partial<SnapshotBot> = {}): SnapshotBot => ({
  nama,
  ruang: "pribadi",
  keadaan,
  aktivitas: "",
  dilaporkanMs: 0,
  tokenHariIni: 0,
  batas: 1000,
  boros: false,
  ...extra,
});

describe("pemetaan keadaan bot ke tujuan avatar", () => {
  it("kerja duduk mengetik, error angkat tangan, mati keluar, nganggur ke beanbag", () => {
    const t = tujuanBot(
      [bot("chat", "kerja"), bot("jadwal", "error"), bot("keuangan", "mati"), bot("logbook", "nganggur"), bot("brief", "nganggur")],
      names,
    );
    expect(t.get("chat")).toEqual({ kind: "duduk", point: "seat_developer_a1", clip: "duduk_ngetik" });
    expect(t.get("jadwal")).toEqual({ kind: "duduk", point: "seat_developer_a2", clip: "angkat_tangan" });
    expect(t.get("keuangan")).toEqual({ kind: "keluar" });
    expect(t.get("logbook")).toEqual({ kind: "duduk", point: "rest_developer_1", clip: "duduk_santai" });
    expect(t.get("brief")).toEqual({ kind: "duduk", point: "rest_developer_2", clip: "duduk_santai" });
  });

  it("lewat batas token angkat tangan walau keadaan tersimpan bukan error", () => {
    const t = tujuanBot([bot("chat", "nganggur", { aktivitas: "batas token" })], names);
    expect(t.get("chat")).toMatchObject({ clip: "angkat_tangan", point: "seat_developer_a1" });
  });

  it("beanbag penuh, sisanya ke titik berdiri", () => {
    const santai = ["chat", "jadwal", "keuangan", "logbook", "brief"].map((n) => bot(n, "nganggur"));
    const t = tujuanBot(santai, names);
    expect(t.get("keuangan")).toEqual({ kind: "duduk", point: "rest_developer_3", clip: "duduk_santai" });
    expect(t.get("logbook")).toEqual({ kind: "berdiri", point: "stand_developer_1", clip: "diam" });
  });

  it("tiap ruangan memakai titiknya sendiri", () => {
    const t = tujuanBot(
      [bot("radar", "kerja", { ruang: "radar" }), bot("tk", "kerja", { ruang: "tk" }), bot("tk-wa", "nganggur", { ruang: "tk" })],
      names,
    );
    expect(t.get("radar")).toEqual({ kind: "duduk", point: "seat_data_science_a1", clip: "duduk_ngetik" });
    expect(t.get("tk")).toEqual({ kind: "duduk", point: "seat_koordinator_1", clip: "duduk_ngetik" });
    expect(t.get("tk-wa")).toEqual({ kind: "duduk", point: "seat_tamu_1", clip: "duduk_santai" });
  });

  it("semua titik yang dipakai ada di gedung.glb", () => {
    const semua = ["chat", "jadwal", "keuangan", "logbook", "brief", "telegram", "whatsapp"].flatMap((n) => [
      bot(n, "kerja"),
      bot(`${n}-x`, "nganggur"),
    ]);
    for (const tj of tujuanBot(semua, names).values()) {
      if (tj.kind !== "keluar") expect(names).toContain(tj.point);
    }
  });

  it("layar laptop mengikuti keadaan", () => {
    const l = warnaLayar([bot("chat", "kerja"), bot("jadwal", "error")], names);
    expect(l.get("developer_a1")).toBe("#2563eb");
    expect(l.get("developer_a2")).toBe("#dc2626");
  });

  it("tampilan avatar stabil per nama", () => {
    expect(rakitanBot("chat", "pribadi")).toEqual(rakitanBot("chat", "pribadi"));
    expect(rakitanBot("radar", "radar").warna.tali_kokard).toBe("#1d4ed8");
  });
});
