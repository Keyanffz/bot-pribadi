// Jalankan di laptop: node scripts/sosmed-login.ts [path-sesi]
// 1. Membuka Chrome biasa (tanpa kendali otomatis, jadi X dan login Google tidak menolak) dengan profil terpisah
//    di data/sosmed-profil. Login sendiri ke X dan Threads, lalu TUTUP jendela Chrome-nya.
// 2. Sesi (cookie) dari profil itu disimpan ke data/sosmed-sesi.json. Profil dan file sesi setara password:
//    jangan di-commit (data/ sudah di .gitignore), salin file sesinya ke VPS saja.
import { spawn } from "node:child_process";
import { chromium } from "playwright-core";

const path = process.argv[2] || "data/sosmed-sesi.json";
const profil = "data/sosmed-profil";
const chrome = process.env.CHROME_PATH || "/usr/bin/google-chrome-stable";
// --password-store=basic: cookie dienkripsi dengan cara yang sama seperti saat Playwright membuka profil ini di langkah 2.
const args = [`--user-data-dir=${profil}`, "--password-store=basic", "--no-first-run", "--no-default-browser-check"];

const proses = spawn(chrome, [...args, "https://x.com/login", "https://www.threads.com/login"], { stdio: "ignore" });
console.log("Login ke X dan Threads di jendela Chrome yang terbuka, lalu TUTUP jendela Chrome-nya...");
await new Promise((ok) => proses.once("exit", ok));

const ctx = await chromium.launchPersistentContext(profil, { headless: true, executablePath: chrome, args: ["--password-store=basic"] });
const sesi = await ctx.storageState({ path });
await ctx.close();

const login = (nama: string, domain: string) => sesi.cookies.some((c) => c.name === nama && c.domain.endsWith(domain));
const tanda = (ok: boolean) => (ok ? "sudah login" : "BELUM login (dilewati Radar)");
console.log(`Sesi disimpan ke ${path}. X: ${tanda(login("auth_token", "x.com"))}, Threads: ${tanda(login("sessionid", "threads.com"))}.`);
