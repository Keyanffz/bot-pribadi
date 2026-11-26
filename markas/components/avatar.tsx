"use client";

import { useFrame } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  AnimationMixer,
  Bone,
  BufferAttribute,
  BufferGeometry,
  Color,
  LoopOnce,
  LoopRepeat,
  Mesh,
  MeshStandardMaterial,
  Skeleton,
  SkinnedMesh,
  type AnimationAction,
  type Group,
  type Object3D,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import type { GLTF } from "three-stdlib";
import { Gerak, type Badan } from "@/lib/scene/gerak";
import type { Graf } from "@/lib/scene/graf";
import type { Klip, Tujuan } from "@/lib/scene/keadaan";
import { bagianTampil, MATERIAL_WARNA, type Rakitan } from "@/lib/scene/tampilan";

// Diambil dari Kelas 3D: bagian badan yang tampil digabung jadi satu SkinnedMesh berwarna per vertex,
// tiap bagian ikut tulang induknya dengan bobot penuh, jadi satu avatar cukup satu draw call.
function buatAvatar(gltf: GLTF, r: Rakitan): Object3D {
  const root = clone(gltf.scene);
  root.traverse((o) => {
    const tampil = bagianTampil(r, o.name);
    if (tampil !== null) o.visible = tampil;
  });
  root.updateMatrixWorld(true);

  const tulang: Bone[] = [];
  const semua: Mesh[] = [];
  const tampil = new Set<Object3D>();
  root.traverse((o) => {
    if (o instanceof Bone) tulang.push(o);
    else if (o instanceof Mesh) semua.push(o);
  });
  root.traverseVisible((o) => tampil.add(o));

  const warna = new Color();
  const bagian: BufferGeometry[] = [];
  for (const m of semua) {
    let induk = m.parent;
    while (induk && !(induk instanceof Bone)) induk = induk.parent;
    m.removeFromParent();
    if (!tampil.has(m)) continue;
    const b = induk ? tulang.indexOf(induk) : 0;
    const mat = m.material as MeshStandardMaterial;
    const name = mat.name as (typeof MATERIAL_WARNA)[number];
    if (MATERIAL_WARNA.includes(name)) warna.set(r.warna[name]);
    else warna.copy(mat.color);

    const g = new BufferGeometry()
      .setIndex(m.geometry.index)
      .setAttribute("position", m.geometry.attributes.position.clone())
      .setAttribute("normal", m.geometry.attributes.normal.clone())
      .applyMatrix4(m.matrixWorld);
    const n = g.attributes.position.count;
    const color = new Float32Array(n * 3);
    const skinIndex = new Uint16Array(n * 4);
    const skinWeight = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      warna.toArray(color, i * 3);
      skinIndex[i * 4] = b;
      skinWeight[i * 4] = 1;
    }
    bagian.push(
      g
        .setAttribute("color", new BufferAttribute(color, 3))
        .setAttribute("skinIndex", new BufferAttribute(skinIndex, 4))
        .setAttribute("skinWeight", new BufferAttribute(skinWeight, 4)),
    );
  }

  const bahan = (semua[0]!.material as MeshStandardMaterial).clone();
  bahan.name = "avatar";
  bahan.color.set("#ffffff");
  bahan.vertexColors = true;
  const mesh = new SkinnedMesh(mergeGeometries(bagian), bahan);
  mesh.frustumCulled = false;
  root.add(mesh);
  mesh.bind(new Skeleton(tulang));
  return root;
}

function useAvatar(gltf: GLTF, rakitan: Rakitan) {
  const kunci = JSON.stringify(rakitan);
  const root = useMemo(() => buatAvatar(gltf, JSON.parse(kunci) as Rakitan), [gltf, kunci]);
  const mixer = useMemo(() => new AnimationMixer(root), [root]);
  const aksi = useMemo(() => new Map(gltf.animations.map((c) => [c.name, mixer.clipAction(c)])), [gltf, mixer]);
  const sekarang = useRef<AnimationAction | null>(null);

  useEffect(
    () => () => {
      mixer.stopAllAction();
      sekarang.current = null;
      root.traverse((o) => {
        if (!(o instanceof SkinnedMesh)) return;
        o.geometry.dispose();
        (o.material as MeshStandardMaterial).dispose();
        o.skeleton.dispose();
      });
    },
    [mixer, root],
  );

  const play = useCallback(
    (clip: Klip, { once = false, fade }: { once?: boolean; fade: number }): number => {
      const next = aksi.get(clip);
      if (!next) return 0;
      const prev = sekarang.current;
      if (prev === next && !once) return next.getClip().duration;
      next.reset();
      next.setLoop(once ? LoopOnce : LoopRepeat, Infinity);
      next.clampWhenFinished = once;
      next.play();
      if (prev && prev !== next) {
        if (fade > 0) prev.crossFadeTo(next, fade, false);
        else prev.stop();
      }
      sekarang.current = next;
      return next.getClip().duration;
    },
    [aksi],
  );

  return { root, mixer, play };
}

export interface Terdaftar {
  group: Group;
  diam: () => boolean;
}

export interface AvatarProps {
  kunci: string;
  gltf: GLTF;
  rakitan: Rakitan;
  graf: Graf;
  pintu: string;
  tujuan: Tujuan;
  daftar: (kunci: string, avatar: Terdaftar | null) => void;
}

export function Avatar({ kunci, gltf, rakitan, graf, pintu, tujuan, daftar }: AvatarProps) {
  const { root, mixer, play } = useAvatar(gltf, rakitan);
  const group = useRef<Group>(null);
  const gerak = useRef<Gerak | null>(null);
  const tujuanAwal = useRef(tujuan);
  const playRef = useRef(play);

  useEffect(() => {
    playRef.current = play;
  });

  useEffect(() => {
    const badan: Badan = {
      pose: (x, z, yaw) => {
        group.current?.position.set(x, 0, z);
        if (group.current) group.current.rotation.y = yaw;
      },
      visible: (v) => {
        if (group.current) group.current.visible = v;
      },
      play: (clip, opsi) => playRef.current(clip, opsi),
    };
    gerak.current = new Gerak(graf, pintu, tujuanAwal.current, badan);
    return () => {
      gerak.current = null;
    };
  }, [graf, pintu, root]);

  useEffect(() => {
    tujuanAwal.current = tujuan;
    gerak.current?.setTujuan(tujuan);
  }, [tujuan]);

  useEffect(() => {
    if (group.current) daftar(kunci, { group: group.current, diam: () => !gerak.current?.sedangJalan });
    return () => daftar(kunci, null);
  }, [daftar, kunci]);

  useFrame((_, dt) => {
    const d = Math.min(dt, 0.1);
    mixer.update(d);
    gerak.current?.update(d);
  });

  return (
    <group ref={group} visible={false}>
      <primitive object={root} />
    </group>
  );
}
