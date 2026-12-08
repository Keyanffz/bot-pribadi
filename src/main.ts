import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { tombolAbsen } from "./absen.ts";
import { config, MODUL } from "./config.ts";
import { handlePesan } from "./core.ts";
import { setPengirim } from "./kirim.ts";
import { putar } from "./penjadwal.ts";
import "./markas-api.ts";
import { mulaiServer } from "./server.ts";
import { denyut } from "./status.ts";
import { getKv, setKv } from "./db.ts";
import { pilihTombol } from "./menu.ts";
import { hapusPapan, type HasilTombol, pasangDaftarPerintah, poll, send } from "./telegram.ts";

// VPS tanpa IPv6: tiap alamat hanya diberi 250 ms (bawaan Node), jadi koneksi IPv4 yang sedikit lambat
// ke Telegram/Google gagal ETIMEDOUT. 2 detik cukup longgar.
setDefaultAutoSelectFamilyAttemptTimeout(2_000);

setPengirim(async (teks, tombol) => {
  await send(config.ownerChatId, teks, tombol);
});

const detak = () => {
  MODUL.forEach(denyut);
  putar().catch((err: unknown) => console.error(err));
};
detak();
setInterval(detak, 60_000);

mulaiServer();
if (process.env.WA_AKTIF === "1") (await import("./whatsapp.ts")).mulaiWhatsApp(handlePesan);
console.log("bot-pribadi jalan, long polling Telegram");
// Menu ada di dalam chat lewat /start, jadi daftar "/" cukup satu.
pasangDaftarPerintah([{ command: "start", description: "Buka menu" }]).catch((err: unknown) => console.error(err));
if (!getKv("papan_lama_dihapus"))
  hapusPapan(config.ownerChatId, "Menu sekarang ada di dalam chat. Ketik /start untuk membukanya.")
    .then(() => setKv("papan_lama_dihapus", "1"))
    .catch((err: unknown) => console.error(err));

async function tombol(data: string): Promise<HasilTombol | undefined> {
  const p = pilihTombol(data);
  if (!p) return tombolAbsen(data);
  if ("layar" in p) return { edit: p.layar };
  if ("tanya" in p) return { pilih: `👉 ${p.label}\n\n${p.tanya}` };
  return { pilih: `👉 ${p.label}`, jalan: () => handlePesan({ teks: p.perintah }) };
}

await poll(handlePesan, tombol);
