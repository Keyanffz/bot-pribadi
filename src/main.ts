import { config, MODUL } from "./config.ts";
import { handlePesan } from "./core.ts";
import { setPengirim } from "./kirim.ts";
import { putar } from "./penjadwal.ts";
import "./markas-api.ts";
import { mulaiServer } from "./server.ts";
import { denyut } from "./status.ts";
import { poll, send } from "./telegram.ts";

setPengirim((teks) => send(config.ownerChatId, teks));

const detak = () => {
  MODUL.forEach(denyut);
  putar().catch((err: unknown) => console.error(err));
};
detak();
setInterval(detak, 60_000);

mulaiServer();
if (process.env.WA_AKTIF === "1") (await import("./whatsapp.ts")).mulaiWhatsApp(handlePesan);
console.log("bot-pribadi jalan, long polling Telegram");
await poll(handlePesan);
