import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const akar = mkdtempSync(join(tmpdir(), "uji-tk-"));
const hasilDir = join(akar, "hasil");
const tkDir = join(akar, "tk");
const bin = join(akar, "bin");
const catatan = join(akar, "perintah.log");
process.env.TELEGRAM_TOKEN ??= "uji";
process.env.TELEGRAM_OWNER_CHAT_ID ??= "1";
process.env.DB_PATH = join(akar, "uji.sqlite");
process.env.DATA_DIR = join(akar, "data");
process.env.TK_HASIL_DIR = hasilDir;
const { bacaHasil, perintahTk, teksHasil } = await import("./tk.ts");
const { jawabKonfirmasi } = await import("./konfirmasi.ts");
const { setPengirim } = await import("./kirim.ts");
const { putar } = await import("./penjadwal.ts");

const penanda = (nama: string) => join(akar, "data", "aksi", nama);

test("perintah hanya diterima persis, dan ditolak kalau belum dipasang", async () => {
  assert.match(perintahTk("/restart tk") ?? "", /belum dipasang/);
  mkdirSync(hasilDir);
  for (const salah of ["/restart", "/update", "/Update TK", "/update  tk", "/update tk sekarang", "/update tk bf", "/update tk be fe", "/restart tk; reboot", "/update@bot tk"])
    assert.match(perintahTk(salah) ?? "", /harus persis/, salah);
  for (const benar of ["/update tk be", "/update tk fe"]) assert.match(perintahTk(benar) ?? "", /saja/, benar);
  await jawabKonfirmasi("tidak");
  for (const bukan of ["update tk", "tolong /update tk", "restart web tk dong", "/rekap"]) assert.equal(perintahTk(bukan), undefined, bukan);
  assert.equal(await jawabKonfirmasi("ya"), undefined, "perintah yang salah tidak membuat konfirmasi");
});

test("penanda baru dibuat sesudah ya, dan tidak bisa menumpuk", async () => {
  assert.match(perintahTk("/update tk") ?? "", /Update TK.*\n.*"ya"/s);
  assert.equal(existsSync(penanda("update-tk")), false);
  assert.match((await jawabKonfirmasi("tidak")) ?? "", /tidak diapa-apakan/);
  assert.equal(await jawabKonfirmasi("ya"), undefined);

  perintahTk("/restart tk");
  assert.match((await jawabKonfirmasi("ya")) ?? "", /Restart TK dijalankan/);
  assert.equal(statSync(penanda("restart-tk")).size, 0);
  assert.equal(existsSync(penanda("update-tk")), false);
  assert.match(perintahTk("/update tk") ?? "", /belum diambil/);
  rmSync(penanda("restart-tk"));
});

test("konfirmasi kedaluwarsa sesudah dua menit", async (t) => {
  perintahTk("/update tk");
  const nanti = Date.now() + 2 * 60_000 + 1;
  t.mock.method(Date, "now", () => nanti);
  assert.equal(await jawabKonfirmasi("ya"), undefined);
  assert.equal(existsSync(penanda("update-tk")), false);
});

// Skrip asli dengan docker, git, dan curl tiruan, supaya format hasilnya teruji sampai ke pembaca bot.
function siapkanTiruan() {
  mkdirSync(join(tkDir, "be", "deploy"), { recursive: true });
  mkdirSync(join(tkDir, "fe"), { recursive: true });
  mkdirSync(bin, { recursive: true });
  const tulis = (path: string, isi: string) => {
    writeFileSync(path, `#!/usr/bin/env bash\n${isi}\n`);
    chmodSync(path, 0o755);
  };
  const catat = `echo "$(basename "$0") $*" >> "${catatan}"; [[ "$(basename "$0") $*" != *"\${GAGAL:-tidak-ada}"* ]]`;
  tulis(join(bin, "docker"), `echo "RAHASIA=isi-env"; ${catat}`);
  tulis(
    join(bin, "git"),
    `repo=$(basename "$2")
if [[ $3 == rev-parse ]]; then [[ -f "${akar}/$repo.baru" ]] && echo bbbbbbb || echo aaaaaaa; exit; fi
${catat.replace("$*", "$repo $3 $4")} || exit 1
touch "${akar}/$repo.baru"`,
  );
  tulis(join(bin, "curl"), `echo "curl \${@: -1}" >> "${catatan}"; printf '%s' "\${KODE:-200}"`);
  mkdirSync(join(akar, "bin-home", "bin"), { recursive: true });
  tulis(join(akar, "bin-home", "bin", "backup-tkta8.sh"), catat);
}

const env = (tambahan: Record<string, string> = {}) => ({
  PATH: `${bin}:${process.env.PATH}`,
  HOME: join(akar, "bin-home"),
  TK_DIR: tkDir,
  TK_HASIL_DIR: hasilDir,
  TK_JEDA: "0",
  ...tambahan,
});

function jalankan(aksi: string, tambahan?: Record<string, string>) {
  rmSync(catatan, { force: true });
  for (const f of ["be.baru", "fe.baru"]) rmSync(join(akar, f), { force: true });
  const { status } = spawnSync("bash", ["scripts/tk/aksi.sh", aksi], { env: env(tambahan) });
  const perintah = existsSync(catatan) ? readFileSync(catatan, "utf8").trim().split("\n") : [];
  return { status, perintah };
}

test("skrip update: urutan langkah, commit sebelum dan sesudah, tanpa keluaran perintah", () => {
  siapkanTiruan();
  const { status, perintah } = jalankan("update");
  assert.equal(status, 0);
  assert.deepEqual(perintah, [
    "backup-tkta8.sh ",
    "git be pull --ff-only",
    "git fe pull --ff-only",
    "docker compose build app queue scheduler fe",
    "docker compose up -d app queue scheduler fe",
    "docker compose exec -T app php artisan migrate --force",
    "curl https://api.tarbiyathulathfal8.cloud/api/v1/health",
    "curl https://tarbiyathulathfal8.cloud",
  ]);
  assert.doesNotMatch(readFileSync(join(hasilDir, "update"), "utf8"), /RAHASIA/);
  assert.equal(statSync(join(hasilDir, "update")).mode & 0o007, 0);
  assert.equal(teksHasil("update", bacaHasil("update")!), "✅ Update TK berhasil.\nBE: aaaaaaa → bbbbbbb\nFE: aaaaaaa → bbbbbbb");
});

test("skrip berhenti di langkah pertama yang gagal", () => {
  const backup = jalankan("update", { GAGAL: "backup" });
  assert.notEqual(backup.status, 0);
  assert.equal(backup.perintah.length, 1);
  assert.match(teksHasil("update", bacaHasil("update")!), /gagal di langkah: backup\.\nBE: aaaaaaa \(tetap\)/);

  const build = jalankan("update", { GAGAL: "compose build" });
  assert.equal(build.perintah.at(-1), "docker compose build app queue scheduler fe");
  assert.match(teksHasil("update", bacaHasil("update")!), /gagal di langkah: docker compose build\.\nBE: aaaaaaa → bbbbbbb[\s\S]*rollback/);

  const situs = jalankan("update", { KODE: "502" });
  assert.notEqual(situs.status, 0);
  assert.equal(bacaHasil("update")?.langkah, "cek api");
});

test("update be dan fe terpisah: sisi lain tidak di-pull, di-build, atau dicek", () => {
  assert.deepEqual(jalankan("update-fe").perintah, [
    "git fe pull --ff-only",
    "docker compose build fe",
    "docker compose up -d fe",
    "curl https://tarbiyathulathfal8.cloud",
  ]);
  assert.equal(teksHasil("update-fe", bacaHasil("update-fe")!), "✅ Update TK (FE) berhasil.\nBE: aaaaaaa (tetap)\nFE: aaaaaaa → bbbbbbb");
  assert.deepEqual(jalankan("update-be").perintah, [
    "backup-tkta8.sh ",
    "git be pull --ff-only",
    "docker compose build app queue scheduler",
    "docker compose up -d app queue scheduler",
    "docker compose exec -T app php artisan migrate --force",
    "curl https://api.tarbiyathulathfal8.cloud/api/v1/health",
  ]);
  assert.equal(bacaHasil("update-be")?.status, "berhasil");
});

test("skrip restart dan argumen asing", () => {
  assert.deepEqual(jalankan("restart").perintah, ["docker compose restart app queue scheduler fe"]);
  assert.equal(bacaHasil("restart")?.status, "berhasil");
  const asing = jalankan("restart; docker compose down -v");
  assert.equal(asing.status, 2);
  assert.deepEqual(asing.perintah, []);
});

test("dua aksi tidak bisa jalan bersamaan", async () => {
  const pemegang = spawn("flock", [join(hasilDir, ".kunci"), "bash", "-c", "echo siap; read"], { stdio: ["pipe", "pipe", "ignore"] });
  await new Promise((selesai) => pemegang.stdout.once("data", selesai));
  const { status, perintah } = jalankan("restart");
  pemegang.stdin.end("\n");
  assert.notEqual(status, 0);
  assert.deepEqual(perintah, []);
  assert.equal(bacaHasil("restart")?.langkah, "aksi lain masih berjalan");
});

const hasil = (id: string, status: string, mulaiMs: number) =>
  writeFileSync(join(hasilDir, "update"), `id=${id}\nstatus=${status}\nmulai=${Math.floor(mulaiMs / 1000)}\nlangkah=migrate\nbe_sebelum=abc1234\nbe_sesudah=abc1234\n`);

test("hasil dikirim sekali, dicoba lagi kalau gagal terkirim", async () => {
  for (const f of ["restart", "update-be", "update-fe"]) rmSync(join(hasilDir, f));
  const terkirim: string[] = [];
  let putus = true;
  setPengirim(async (teks) => {
    if (putus) throw new Error("Telegram putus");
    terkirim.push(teks);
  });
  const now = Date.now();
  hasil("100-1", "jalan", now);
  await putar(now);
  assert.match(perintahTk("/restart tk") ?? "", /Update TK masih berjalan/);

  hasil("100-1", "berhasil", now);
  await putar(now);
  putus = false;
  await putar(now + 60_000);
  assert.equal(terkirim.length, 0, "jeda sebelum coba ulang");
  await putar(now + 11 * 60_000);
  await putar(now + 12 * 60_000);
  assert.equal(terkirim.length, 1);
  assert.match(terkirim[0]!, /Update TK berhasil/);

  hasil("200-2", "jalan", now);
  await putar(now + 36 * 60_000);
  await putar(now + 37 * 60_000);
  assert.equal(terkirim.length, 2);
  assert.match(terkirim[1]!, /terputus.*migrate/);
});

test("hasil yang sudah terkirim tidak dikirim ulang sesudah bot restart", () => {
  const kode = `
    const { setPengirim } = await import("./src/kirim.ts");
    await import("./src/tk.ts");
    const { putar } = await import("./src/penjadwal.ts");
    setPengirim(async (t) => console.log(t));
    await putar();`;
  const bot = () => spawnSync(process.execPath, ["--input-type=module", "-e", kode], { env: { ...process.env, DB_PATH: join(akar, "restart.sqlite") }, encoding: "utf8" }).stdout;
  hasil("300-3", "gagal", Date.now());
  assert.match(bot(), /gagal di langkah: migrate/);
  assert.equal(bot(), "");
});
