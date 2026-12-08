import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { tombolAbsen } from "./absen.ts";
import { config, MODUL } from "./config.ts";
import { handlePesan } from "./core.ts";
import { setPengirim } from "./kirim.ts";
import { putar } from "./penjadwal.ts";
import "./markas-api.ts";
import { mulaiServer } from "./server.ts";
import { denyut } from "./status.ts";
import { DAFTAR_PERINTAH } from "./menu.ts";
import { pasangDaftarPerintah, poll, send } from "./telegram.ts";

// VPS tanpa IPv6: tiap alamat hanya diberi 250 ms (bawaan Node), jadi koneksi IPv4 yang sedikit lambat
// ke Telegram/Google gagal ETIMEDOUT. 2 detik cukup longgar.
setDefaultAutoSelectFamilyAttemptTimeout(2_000);

setPengirim((teks, tombol) => send(config.ownerChatId, teks, tombol));

const detak = () => {
  MODUL.forEach(denyut);
  putar().catch((err: unknown) => console.error(err));
};
detak();
setInterval(detak, 60_000);

mulaiServer();
if (process.env.WA_AKTIF === "1") (await import("./whatsapp.ts")).mulaiWhatsApp(handlePesan);
console.log("bot-pribadi jalan, long polling Telegram");
pasangDaftarPerintah(DAFTAR_PERINTAH).catch((err: unknown) => console.error(err));
await poll(handlePesan, tombolAbsen);
