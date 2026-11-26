"use client";

import { Html, OrbitControls, useGLTF } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Suspense, useCallback, useEffect, useMemo, useRef, type RefObject } from "react";
import { Vector3, type Box3 } from "three";
import type { OrbitControls as OrbitImpl } from "three-stdlib";
import { useSnapshot } from "@/lib/data";
import { butuhBantuan, formatToken, rakitanBot, RUANG, tujuanBot, warnaLayar, type Snapshot } from "@/lib/markas";
import { Avatar, type Terdaftar } from "./avatar";
import { siapkan, type Dunia } from "./dunia";
import { PapanToken } from "./papan-token";

const MODEL = { gedung: "/models/gedung.glb", laki: "/models/avatar-laki.glb", perempuan: "/models/avatar-perempuan.glb" };
useGLTF.preload(Object.values(MODEL));

export function Markas() {
  const { data, tersambung } = useSnapshot();
  const labelEl = useRef(new Map<string, HTMLDivElement>());
  const avatars = useRef(new Map<string, Terdaftar>());

  return (
    <main className="markas">
      <Canvas camera={{ fov: 45, near: 0.1, far: 200, position: [8, 14, 14] }} dpr={[1, 2]}>
        <color attach="background" args={["#e7dfd0"]} />
        <hemisphereLight args={["#fffaf0", "#9c937f", 1.5]} />
        <directionalLight position={[12, 18, 10]} intensity={1.6} />
        <directionalLight position={[-8, 10, -6]} intensity={0.5} />
        <Suspense fallback={null}>{data && <Isi data={data} avatars={avatars} labelEl={labelEl} />}</Suspense>
      </Canvas>

      <div className="lapisan-label" aria-hidden>
        {data?.bot.map((b) => (
          <div
            key={b.nama}
            className={`label ${b.keadaan}${b.boros ? " boros" : ""}`}
            ref={(el) => {
              if (el) labelEl.current.set(b.nama, el);
              else labelEl.current.delete(b.nama);
            }}
          >
            <b>
              {butuhBantuan(b) ? "✋ " : ""}
              {b.nama}
            </b>
            {b.aktivitas && <span>{b.aktivitas}</span>}
            {b.tokenHariIni > 0 && (
              <span className="token">
                {b.boros ? "⚠ " : ""}
                {formatToken(b.tokenHariIni)} token
              </span>
            )}
          </div>
        ))}
      </div>

      <header className="kepala">
        <h1>Markas Bot</h1>
        <span className={tersambung ? "hidup" : "putus"}>{tersambung ? "langsung" : "terputus, mencoba lagi"}</span>
      </header>
      {!data && <p className="memuat">Memuat data bot…</p>}
      <ul className="daftar">
        {data?.bot.map((b) => (
          <li key={b.nama} className={b.keadaan}>
            {b.nama}: {b.keadaan}
            {b.aktivitas ? ` (${b.aktivitas})` : ""}
          </li>
        ))}
      </ul>
    </main>
  );
}

function Isi({
  data,
  avatars,
  labelEl,
}: {
  data: Snapshot;
  avatars: RefObject<Map<string, Terdaftar>>;
  labelEl: RefObject<Map<string, HTMLDivElement>>;
}) {
  const gedung = useGLTF(MODEL.gedung);
  const laki = useGLTF(MODEL.laki);
  const perempuan = useGLTF(MODEL.perempuan);
  const dunia = useMemo(() => siapkan(gedung.scene.clone(true)), [gedung.scene]);
  const daftar = useCallback(
    (kunci: string, a: Terdaftar | null) => {
      if (a) avatars.current.set(kunci, a);
      else avatars.current.delete(kunci);
    },
    [avatars],
  );

  const tujuan = useMemo(() => tujuanBot(data.bot, dunia.names), [data.bot, dunia]);
  const layar = useMemo(() => warnaLayar(data.bot, dunia.names), [data.bot, dunia]);

  return (
    <>
      <Gedung dunia={dunia} layar={layar} avatars={avatars} />
      {data.bot.map((b) => {
        const t = tujuan.get(b.nama);
        if (!t) return null;
        const rakitan = rakitanBot(b.nama, b.ruang);
        return (
          <Avatar
            key={b.nama}
            kunci={b.nama}
            gltf={rakitan.tipe === "laki" ? laki : perempuan}
            rakitan={rakitan}
            graf={dunia.graf}
            pintu="door_gedung"
            tujuan={t}
            daftar={daftar}
          />
        );
      })}
      <PapanDinding dunia={dunia} data={data} />
      <PapanRuang dunia={dunia} data={data} />
      <PosisiLabel avatars={avatars} labelEl={labelEl} />
      <Orbit box={dunia.bounds} />
    </>
  );
}

function PapanRuang({ dunia, data }: { dunia: Dunia; data: Snapshot }) {
  return (
    <>
      {Object.values(RUANG).map((r) => {
        const p = dunia.graf.titik.get(r.pintu);
        if (!p) return null;
        const tk = r.kelas === "koordinator";
        return (
          <Html key={r.pintu} position={[p.x, 3.2, p.z]} center className="nama-ruang">
            {r.judul}
            {tk && <small>antrean {data.tk.antrean ?? "–"}</small>}
          </Html>
        );
      })}
    </>
  );
}

// Papan token menempel di dinding Ruang Pribadi yang berhadapan dengan pintunya.
function PapanDinding({ dunia, data }: { dunia: Dunia; data: Snapshot }) {
  const letak = useMemo(() => {
    const box = dunia.lantai.get(RUANG.pribadi.kelas);
    const pintu = dunia.graf.titik.get(RUANG.pribadi.pintu);
    if (!box || !pintu) return null;
    const c = box.getCenter(new Vector3());
    const d = { x: Math.sin(pintu.yaw), z: Math.cos(pintu.yaw) };
    const sumbuX = Math.abs(d.x) > Math.abs(d.z);
    const setengah = sumbuX ? (box.max.x - box.min.x) / 2 : (box.max.z - box.min.z) / 2;
    const arah = sumbuX ? { x: Math.sign(d.x), z: 0 } : { x: 0, z: Math.sign(d.z) };
    return {
      posisi: [c.x + arah.x * (setengah - 0.08), 1.75, c.z + arah.z * (setengah - 0.08)] as [number, number, number],
      rotasi: Math.atan2(arah.x, arah.z) + Math.PI,
    };
  }, [dunia]);
  if (!letak) return null;
  return (
    <Html transform position={letak.posisi} rotation-y={letak.rotasi} distanceFactor={2.2} className="papan-dinding">
      <PapanToken data={data} />
    </Html>
  );
}

function PosisiLabel({
  avatars,
  labelEl,
}: {
  avatars: RefObject<Map<string, Terdaftar>>;
  labelEl: RefObject<Map<string, HTMLDivElement>>;
}) {
  const v = useMemo(() => new Vector3(), []);
  useFrame(({ camera, size }) => {
    for (const [kunci, el] of labelEl.current) {
      const a = avatars.current.get(kunci);
      if (!a || !a.group.visible) {
        el.style.display = "none";
        continue;
      }
      const jarak = camera.position.distanceTo(a.group.position);
      v.copy(a.group.position);
      v.y += 2.05;
      v.project(camera);
      if (v.z > 1) {
        el.style.display = "none";
        continue;
      }
      const x = (v.x * 0.5 + 0.5) * size.width;
      const y = (-v.y * 0.5 + 0.5) * size.height;
      el.style.display = "block";
      el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%) scale(${Math.min(1.1, Math.max(0.55, 11 / jarak))})`;
      el.style.zIndex = String(1000 - Math.round(jarak * 10));
    }
  });
  return null;
}

function Gedung({ dunia, layar, avatars }: { dunia: Dunia; layar: Map<string, string>; avatars: RefObject<Map<string, Terdaftar>> }) {
  const arah = useMemo(() => new Vector3(), []);

  useEffect(() => {
    for (const [key, m] of dunia.layar) {
      const c = layar.get(key) ?? "#0c0a09";
      m.color.set(c);
      m.emissive.set(c);
      m.emissiveIntensity = 0.7;
    }
  }, [dunia, layar]);

  useFrame(({ camera, controls }, dt) => {
    const target = (controls as OrbitImpl | null)?.target;
    if (target) {
      arah.subVectors(camera.position, target);
      const len = Math.hypot(arah.x, arah.z) || 1;
      for (const w of dunia.dinding) w.obj.visible = (arah.x * w.normal.x + arah.z * w.normal.z) / len < 0.3;
    }
    for (const p of dunia.pintu) {
      let dekat = false;
      for (const a of avatars.current.values()) {
        if (a.group.visible && Math.hypot(a.group.position.x - p.center.x, a.group.position.z - p.center.z) < 1.4) dekat = true;
      }
      const ke = dekat ? 0 : p.tutup;
      p.pivot.rotation.y += (ke - p.pivot.rotation.y) * Math.min(1, dt * 5);
    }
  });

  return <primitive object={dunia.root} />;
}

function Orbit({ box }: { box: Box3 }) {
  const ref = useRef<OrbitImpl>(null);
  const camera = useThree((s) => s.camera);

  useEffect(() => {
    const c = box.getCenter(new Vector3());
    const size = box.getSize(new Vector3());
    const r = Math.max(size.x, size.z);
    c.y = 0;
    camera.position.set(c.x + r * 0.2, r * 0.8, c.z + r * 0.75);
    ref.current?.target.copy(c);
    ref.current?.update();
  }, [box, camera]);

  return (
    <OrbitControls
      ref={ref}
      makeDefault
      enableDamping
      minPolarAngle={0.2}
      maxPolarAngle={1.2}
      minDistance={3}
      maxDistance={40}
      onChange={() => {
        const t = ref.current?.target;
        if (!t) return;
        t.x = Math.min(box.max.x, Math.max(box.min.x, t.x));
        t.z = Math.min(box.max.z, Math.max(box.min.z, t.z));
        t.y = 0;
      }}
    />
  );
}
