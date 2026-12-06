import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { kumpulJejak, linkGithub } from "./jejak-kumpul.ts";

const TANGGAL = "2026-11-24";
const EMAIL = "aku@contoh.test";

function repo(dir: string, remote: string, commits: { email: string; waktu: string; pesan: string }[]): void {
  mkdirSync(dir, { recursive: true });
  const git = (args: string[], env: Record<string, string> = {}) =>
    execFileSync("git", ["-C", dir, ...args], { env: { ...process.env, ...env }, stdio: "ignore" });
  git(["init", "-q"]);
  git(["remote", "add", "origin", remote]);
  commits.forEach((c, i) => {
    writeFileSync(join(dir, `f${i}.txt`), String(i));
    git(["add", "."]);
    git(["-c", `user.email=${c.email}`, "-c", "user.name=X", "commit", "-q", "-m", c.pesan], {
      GIT_AUTHOR_DATE: c.waktu,
      GIT_COMMITTER_DATE: c.waktu,
    });
  });
}

test("mengumpulkan commit, log vault, dan sesi kemarin; TK disamarkan", () => {
  const akar = mkdtempSync(join(tmpdir(), "jejak-"));
  try {
    const sem = join(akar, "sem5");
    repo(join(sem, "proyek-a"), "git@github.com:aku/proyek-a.git", [
      { email: EMAIL, waktu: "2026-11-24T10:00:00+07:00", pesan: "tambah fitur login" },
      { email: EMAIL, waktu: "2026-11-24T23:30:00+07:00", pesan: "perbaiki typo" },
      { email: EMAIL, waktu: "2026-11-25T00:30:00+07:00", pesan: "besoknya" },
      { email: "teman@contoh.test", waktu: "2026-11-24T11:00:00+07:00", pesan: "punya teman" },
    ]);
    repo(join(sem, "induk", "sub-web"), "https://github.com/aku/sub-web.git", [
      { email: EMAIL, waktu: "2026-11-24T08:00:00+07:00", pesan: "commit di repo bersarang" },
    ]);
    repo(join(sem, "TK_TA8_BE"), "https://github.com/aku/TK_TA8_BE.git", [
      { email: EMAIL, waktu: "2026-11-24T09:00:00+07:00", pesan: "data murid rahasia" },
    ]);

    const vault = join(akar, "vault");
    mkdirSync(join(vault, "Projects", "Proyek A", "Log"), { recursive: true });
    writeFileSync(
      join(vault, "Projects", "Proyek A", "Log", "Proyek A - Log 2026-11.md"),
      "- 2026-11-23: kemarin lusa\n- 2026-11-24: bikin login\n  - test 5 lulus\n- 2026-11-25: hari ini\n",
    );
    mkdirSync(join(vault, "Projects", "TK Tarbiyathul Athfal 8", "Log"), { recursive: true });
    writeFileSync(join(vault, "Projects", "TK Tarbiyathul Athfal 8", "Log", "TK Tarbiyathul Athfal 8 - Log 2026-11.md"), "- 2026-11-24: absensi guru Bu Siti\n");

    const claude = join(akar, "claude");
    const sesi = (folder: string, baris: object[]) => {
      mkdirSync(join(claude, folder), { recursive: true });
      writeFileSync(join(claude, folder, "s.jsonl"), baris.map((b) => JSON.stringify(b)).join("\n"));
    };
    sesi("-proyek-a", [
      { type: "user", timestamp: "2026-11-24T03:00:00Z", cwd: "/x/proyek-a", message: { content: "<command-name>/start</command-name>" } },
      { type: "user", timestamp: "2026-11-24T03:01:00Z", cwd: "/x/proyek-a", message: { content: [{ type: "text", text: "buat halaman login" }] } },
      { type: "assistant", message: { content: "ISI PERCAKAPAN JANGAN DIAMBIL" } },
    ]);
    sesi("-tk", [{ type: "user", timestamp: "2026-11-24T05:00:00Z", cwd: "/x/TK_TA8_FE", message: { content: "nama wali murid" } }]);
    sesi("-lama", [{ type: "user", timestamp: "2026-11-20T05:00:00Z", cwd: "/x/lama", message: { content: "dulu" } }]);

    const j = kumpulJejak({ tanggal: TANGGAL, akarRepo: sem, vault, proyekClaude: claude, email: EMAIL });

    assert.deepEqual(
      j.commit.map((c) => c.pesan).sort(),
      ["commit di repo bersarang", "perbaiki typo", "tambah fitur login"],
    );
    assert.match(j.commit.find((c) => c.repo === "proyek-a")?.link ?? "", /^https:\/\/github\.com\/aku\/proyek-a\/commit\/[0-9a-f]{40}$/);
    assert.deepEqual(j.log, [{ proyek: "Proyek A", isi: "bikin login\n- test 5 lulus" }]);
    assert.deepEqual(j.sesi, [{ folder: "proyek-a", judul: "buat halaman login" }]);
    assert.equal(j.tk, true);

    const semua = JSON.stringify(j);
    for (const rahasia of ["data murid", "Bu Siti", "wali murid", "ISI PERCAKAPAN", "TK_TA8"]) {
      assert.ok(!semua.includes(rahasia), `bocor: ${rahasia}`);
    }
  } finally {
    rmSync(akar, { recursive: true, force: true });
  }
});

test("link GitHub dari berbagai bentuk remote", () => {
  assert.equal(linkGithub("git@github.com:aku/repo.git"), "https://github.com/aku/repo");
  assert.equal(linkGithub("https://github.com/aku/repo.git\n"), "https://github.com/aku/repo");
  assert.equal(linkGithub("https://gitlab.com/aku/repo.git"), undefined);
});
