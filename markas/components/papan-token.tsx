import { formatToken, type Snapshot } from "@/lib/markas";

const HARI = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

export function PapanToken({ data }: { data: Snapshot }) {
  const t = data.token;
  if (!t.tersedia) return <div className="papan">Data token 9router belum terbaca.</div>;
  const maks = Math.max(1, ...t.harian.map((h) => h.token));
  const perBot = Object.entries(t.perBot).sort((a, b) => b[1] - a[1]);
  const perModel = Object.entries(t.perModel).sort((a, b) => b[1] - a[1]);
  const persenJatah = Math.min(100, Math.round((t.jatahGemini.terpakai / Math.max(1, t.jatahGemini.batas)) * 100));
  const boros = new Set(data.bot.filter((b) => b.boros).map((b) => b.nama));

  return (
    <div className="papan">
      <h2>Token hari ini</h2>
      <p className="angka">{t.hariIni.toLocaleString("id-ID")}</p>

      <div className="kolom">
        <section>
          <h3>Per bot</h3>
          {perBot.length === 0 && <p className="redup">Belum ada pemakaian.</p>}
          {perBot.map(([n, v]) => (
            <p key={n} className={boros.has(n) ? "boros" : undefined}>
              {boros.has(n) ? "⚠ " : ""}
              {n} <b>{formatToken(v)}</b>
            </p>
          ))}
        </section>
        <section>
          <h3>Per model</h3>
          {perModel.map(([n, v]) => (
            <p key={n}>
              {n.replace(/^gemini\//, "")} <b>{formatToken(v)}</b>
            </p>
          ))}
        </section>
      </div>

      <h3>Sisa jatah gratis Gemini</h3>
      <div className="meter" role="meter" aria-valuenow={persenJatah} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: `${persenJatah}%` }} />
      </div>
      <p className="redup">
        {formatToken(t.jatahGemini.sisa)} dari {formatToken(t.jatahGemini.batas)} tersisa
      </p>

      <h3>7 hari</h3>
      <div className="grafik">
        {t.harian.map((h) => (
          <div key={h.tanggal} title={`${h.tanggal}: ${h.token.toLocaleString("id-ID")}`}>
            <span style={{ height: `${Math.max(2, (h.token / maks) * 100)}%` }} />
            <small>{HARI[new Date(`${h.tanggal}T12:00:00Z`).getUTCDay()]}</small>
          </div>
        ))}
      </div>
    </div>
  );
}
