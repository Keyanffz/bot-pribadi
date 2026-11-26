// Pasangkan nomor WA cadangan ke bot. Di VPS, dengan bot dihentikan dulu:
//   sudo systemctl stop bot-pribadi
//   sudo -u keybot env DATA_DIR=/var/lib/keybot node /opt/bot-pribadi/scripts/wa-pair.ts 62812xxxx
//   sudo systemctl start bot-pribadi
import { DisconnectReason } from "baileys";
import { bukaSoket, folderAuth } from "../src/wa-soket.ts";

const nomor = (process.argv[2] ?? process.env.WA_NOMOR_BOT ?? "").replace(/\D/g, "");
if (!/^62\d{8,13}$/.test(nomor)) {
  console.error("Pakai nomor cadangan berformat 62xxxxxxxxxx, contoh: node scripts/wa-pair.ts 6281234567890");
  process.exit(1);
}

let percobaan = 0;
const batas = setTimeout(() => {
  console.error("Waktu habis (5 menit). Ulangi.");
  process.exit(1);
}, 5 * 60_000);

async function mulai(): Promise<void> {
  const { sock, terdaftar } = await bukaSoket();
  if (terdaftar && percobaan === 0) {
    console.log(`Sudah terpasang (data di ${folderAuth()}). Hapus folder itu kalau mau memasangkan ulang.`);
    process.exit(0);
  }
  let diminta = false;
  sock.ev.on("connection.update", async ({ connection, qr, lastDisconnect }) => {
    if (qr && !diminta && !terdaftar) {
      diminta = true;
      const kode = await sock.requestPairingCode(nomor);
      console.log(`\nKode pairing: ${kode.match(/.{1,4}/g)?.join("-") ?? kode}`);
      console.log("Di HP nomor cadangan: WhatsApp > Perangkat tertaut > Tautkan perangkat > Tautkan dengan nomor telepon.\n");
    }
    if (connection === "open") {
      console.log("Tersambung. Data sesi tersimpan. Nyalakan lagi bot.");
      clearTimeout(batas);
      setTimeout(() => process.exit(0), 2_000);
    }
    if (connection === "close") {
      const kode = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
      if (kode === DisconnectReason.restartRequired && percobaan++ < 3) return void mulai();
      console.error(`Terputus (${kode ?? "?"}).`);
      process.exit(1);
    }
  });
}

await mulai();
