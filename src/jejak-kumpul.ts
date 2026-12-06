import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";

export type Jejak = {
  tanggal: string;
  commit: { repo: string; pesan: string; link?: string }[];
  log: { proyek: string; isi: string }[];
  sesi: { folder: string; judul: string }[];
  tk: boolean;
};

export type OpsiKumpul = {
  tanggal: string;
  akarRepo: string;
  vault: string;
  proyekClaude: string;
  email: string;
  polaTk?: RegExp;
};

const POLA_TK = /TK_TA8|TK Tarbiyathul/i;
const KEDALAMAN_REPO = 3;

function awal(tanggal: string): string {
  return `${tanggal}T00:00:00+07:00`;
}

function besok(tanggal: string): string {
  return new Date(Date.parse(awal(tanggal)) + 86_400_000 + 7 * 3600_000).toISOString().slice(0, 10);
}

export function cariRepo(akar: string, kedalaman = KEDALAMAN_REPO): string[] {
  if (!existsSync(akar)) return [];
  if (existsSync(join(akar, ".git"))) return [akar];
  if (kedalaman === 0) return [];
  return readdirSync(akar, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith(".") && d.name !== "node_modules")
    .flatMap((d) => cariRepo(join(akar, d.name), kedalaman - 1));
}

export function linkGithub(remote: string): string | undefined {
  const m = /github\.com[:/]([^/]+)\/(.+?)(?:\.git)?\/?$/.exec(remote.trim());
  return m ? `https://github.com/${m[1]}/${m[2]}` : undefined;
}

function git(repo: string, args: string[]): string {
  try {
    return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return "";
  }
}

function kumpulCommit(o: OpsiKumpul, polaTk: RegExp): { commit: Jejak["commit"]; tk: boolean } {
  const commit: Jejak["commit"] = [];
  let tk = false;
  for (const repo of cariRepo(o.akarRepo)) {
    const keluaran = git(repo, [
      "log",
      "--all",
      `--author=${o.email}`,
      `--since=${awal(o.tanggal)}`,
      `--until=${awal(besok(o.tanggal))}`,
      "--format=%H%x1f%s",
    ]);
    const baris = [...new Set(keluaran.split("\n").filter(Boolean))];
    if (baris.length === 0) continue;
    if (polaTk.test(repo)) {
      tk = true;
      continue;
    }
    const web = linkGithub(git(repo, ["remote", "get-url", "origin"]));
    for (const b of baris) {
      const [hash = "", pesan = ""] = b.split("\x1f");
      commit.push({ repo: basename(repo), pesan, link: web ? `${web}/commit/${hash}` : undefined });
    }
  }
  return { commit, tk };
}

function kumpulLog(o: OpsiKumpul, polaTk: RegExp): { log: Jejak["log"]; tk: boolean } {
  const log: Jejak["log"] = [];
  let tk = false;
  const akarProyek = join(o.vault, "Projects");
  if (!existsSync(akarProyek)) return { log, tk };
  for (const proyek of readdirSync(akarProyek)) {
    const file = join(akarProyek, proyek, "Log", `${proyek} - Log ${o.tanggal.slice(0, 7)}.md`);
    if (!existsSync(file)) continue;
    const baris = readFileSync(file, "utf8").split("\n");
    const i = baris.findIndex((b) => b.startsWith(`- ${o.tanggal}:`));
    if (i < 0) continue;
    if (polaTk.test(proyek)) {
      tk = true;
      continue;
    }
    const isi = [baris[i]?.slice(`- ${o.tanggal}:`.length).trim() ?? ""];
    for (const b of baris.slice(i + 1)) {
      if (!/^\s+\S/.test(b)) break;
      isi.push(b.trim());
    }
    log.push({ proyek, isi: isi.filter(Boolean).join("\n") });
  }
  return { log, tk };
}

function teksPesan(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((c: unknown) => (typeof c === "object" && c !== null && (c as { type?: unknown }).type === "text" ? String((c as { text?: unknown }).text ?? "") : ""))
      .join(" ");
  }
  return "";
}

function kumpulSesi(o: OpsiKumpul, polaTk: RegExp): { sesi: Jejak["sesi"]; tk: boolean } {
  const sesi: Jejak["sesi"] = [];
  let tk = false;
  if (!existsSync(o.proyekClaude)) return { sesi, tk };
  const dari = Date.parse(awal(o.tanggal));
  const sampai = Date.parse(awal(besok(o.tanggal)));

  for (const folder of readdirSync(o.proyekClaude)) {
    const dir = join(o.proyekClaude, folder);
    if (!statSync(dir).isDirectory()) continue;
    for (const nama of readdirSync(dir).filter((f) => f.endsWith(".jsonl"))) {
      const file = join(dir, nama);
      if (statSync(file).mtimeMs < dari) continue;
      let judul = "";
      let permintaan = "";
      let cwd = "";
      let aktif = false;
      for (const baris of readFileSync(file, "utf8").split("\n")) {
        if (!baris.includes('"custom-title"') && !baris.includes('"type":"user"')) continue;
        let o2: Record<string, unknown>;
        try {
          o2 = JSON.parse(baris) as Record<string, unknown>;
        } catch {
          continue;
        }
        if (o2.type === "custom-title" && typeof o2.customTitle === "string") judul = o2.customTitle;
        if (o2.type !== "user" || o2.isSidechain === true) continue;
        const ts = Date.parse(String(o2.timestamp ?? ""));
        if (ts >= dari && ts < sampai) aktif = true;
        if (!cwd && typeof o2.cwd === "string") cwd = o2.cwd;
        if (!permintaan) {
          const t = teksPesan((o2.message as { content?: unknown } | undefined)?.content).trim();
          if (t && !t.startsWith("<")) permintaan = t;
        }
      }
      if (!aktif) continue;
      if (polaTk.test(cwd || folder)) {
        tk = true;
        continue;
      }
      const ringkas = (judul || permintaan || "(tanpa judul)").replace(/\s+/g, " ").slice(0, 120);
      sesi.push({ folder: cwd ? basename(cwd) : folder, judul: ringkas });
    }
  }
  return { sesi, tk };
}

export function kumpulJejak(o: OpsiKumpul): Jejak {
  const polaTk = o.polaTk ?? POLA_TK;
  const c = kumpulCommit(o, polaTk);
  const l = kumpulLog(o, polaTk);
  const s = kumpulSesi(o, polaTk);
  return { tanggal: o.tanggal, commit: c.commit, log: l.log, sesi: s.sesi, tk: c.tk || l.tk || s.tk };
}
