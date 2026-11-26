import { timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { config } from "./config.ts";

const MAKS_BODY = 1_000_000;

export type Rute = (req: IncomingMessage, res: ServerResponse, body: string) => Promise<void> | void;

const rute = new Map<string, Rute>();

export function daftarRute(methodPath: string, fn: Rute): void {
  rute.set(methodPath, fn);
}

export function kirimJson(res: ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(data));
}

export function tokenCocok(req: IncomingMessage, rahasia: string | undefined): boolean {
  if (!rahasia) return false;
  const dikirim = Buffer.from((req.headers.authorization ?? "").replace(/^Bearer\s+/i, ""));
  const harus = Buffer.from(rahasia);
  return dikirim.length === harus.length && timingSafeEqual(dikirim, harus);
}

function bacaBody(req: IncomingMessage): Promise<string> {
  return new Promise((ok, gagal) => {
    let total = 0;
    const potongan: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      total += c.length;
      if (total > MAKS_BODY) {
        gagal(new Error("body terlalu besar"));
        req.destroy();
        return;
      }
      potongan.push(c);
    });
    req.on("end", () => ok(Buffer.concat(potongan).toString("utf8")));
    req.on("error", gagal);
  });
}

export function mulaiServer(): void {
  const server = createServer(async (req, res) => {
    const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    const fn = rute.get(`${req.method} ${path}`);
    if (!fn) return kirimJson(res, 404, { error: "tidak ada" });
    try {
      const body = req.method === "POST" ? await bacaBody(req) : "";
      await fn(req, res, body);
    } catch (err) {
      console.error(`http ${req.method} ${path}:`, err);
      if (!res.headersSent) kirimJson(res, 500, { error: "gagal" });
      else res.end();
    }
  });
  server.listen(config.httpPort, "127.0.0.1", () => console.log(`http 127.0.0.1:${config.httpPort}`));
}
