// Jalankan di laptop: node --env-file=.env scripts/google-login.ts
// Butuh GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET (OAuth client tipe Desktop). Refresh token hanya dicetak ke terminal.
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";

const SCOPES = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/drive.file",
];

const clientId = process.env.GOOGLE_CLIENT_ID;
const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
if (!clientId || !clientSecret) {
  console.error("Isi GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET di .env dulu.");
  process.exit(1);
}

const verifier = randomBytes(32).toString("base64url");
const challenge = createHash("sha256").update(verifier).digest("base64url");
const state = randomBytes(16).toString("hex");

const server = createServer();
server.listen(0, "127.0.0.1");
await new Promise((ok) => server.once("listening", ok));
const port = (server.address() as { port: number }).port;
const redirectUri = `http://127.0.0.1:${port}`;

const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
url.search = new URLSearchParams({
  client_id: clientId,
  redirect_uri: redirectUri,
  response_type: "code",
  scope: SCOPES.join(" "),
  access_type: "offline",
  prompt: "consent",
  state,
  code_challenge: challenge,
  code_challenge_method: "S256",
}).toString();

console.log("Buka URL ini di browser, login dengan akun Google pribadimu, lalu izinkan:\n");
console.log(url.toString());
console.log("\nMenunggu (batas 5 menit)...");

const batas = setTimeout(() => {
  console.error("Waktu habis.");
  process.exit(1);
}, 5 * 60_000);

server.on("request", async (req, res) => {
  const q = new URL(req.url ?? "/", redirectUri).searchParams;
  const code = q.get("code");
  if (!code || q.get("state") !== state) {
    res.writeHead(400).end("Permintaan tidak valid.");
    return;
  }
  res.writeHead(200, { "content-type": "text/plain; charset=utf-8" }).end("Berhasil. Tutup tab ini dan kembali ke terminal.");
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
      code_verifier: verifier,
    }),
  });
  const data = (await tokenRes.json()) as { refresh_token?: string; scope?: string; error?: string };
  clearTimeout(batas);
  server.close();
  if (!data.refresh_token) {
    console.error(`Gagal: ${data.error ?? "refresh token tidak dikirim"}`);
    process.exit(1);
  }
  console.log(`\nScope: ${data.scope}`);
  console.log("\nGOOGLE_REFRESH_TOKEN (salin ke env, jangan simpan di repo atau vault):\n");
  console.log(data.refresh_token);
});
