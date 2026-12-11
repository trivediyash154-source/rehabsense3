"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Html, Line, OrbitControls } from "@react-three/drei";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import type { Pair } from "@/lib/biomech";

/**
 * Bilateral cyclogram in 3D. X = left knee flexion, Y = right knee flexion,
 * Z = time. A perfectly symmetric movement stays on the diagonal plane L = R;
 * the far wall carries the classic 2D angle–angle diagram. The trajectory is
 * tinted by which knee is bent more at each moment.
 */
export type CycloView = "oblique" | "cyclogram";

const W = 2.2; // width/height of the angle axes in scene units
const D = 3.4; // depth of the time axis

type Pal = { ink: string; faint: string; grid: string; left: string; right: string; even: string; wall: string };

export function cycloPalette(theme: "light" | "dark"): Pal {
  return theme === "light"
    ? { ink: "#0d1522", faint: "#6b7689", grid: "#d3dae4", left: "#2563eb", right: "#d97706", even: "#334155", wall: "#ffffff" }
    : { ink: "#e7ecf3", faint: "#7b8698", grid: "#273142", left: "#6ea2ff", right: "#f2a65a", even: "#cbd5e1", wall: "#0f141c" };
}

const VIEWS: Record<CycloView, [number, number, number]> = {
  oblique: [5.2, 2.6, 5.0],
  cyclogram: [0.0001, 0.0001, 7.4],
};

// The symmetry plane contains the diagonal L = R and the time axis.
const SYM_Q = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(
    new THREE.Vector3(1, 1, 0).normalize(),
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(1, -1, 0).normalize(),
  ),
);

function useScales(pair: Pair) {
  return useMemo(() => {
    let hi = 30;
    let lo = 0;
    for (let i = 0; i < pair.L.length; i++) {
      hi = Math.max(hi, pair.L[i], pair.R[i]);
      lo = Math.min(lo, pair.L[i], pair.R[i]);
    }
    const max = Math.min(180, Math.ceil(hi / 30) * 30);
    const min = Math.max(-60, Math.floor(lo / 30) * 30);
    const T = pair.t[pair.t.length - 1] || 1;
    const a = (deg: number) => ((Math.max(min, Math.min(max, deg)) - min) / (max - min)) * W - W / 2;
    const z = (t: number) => (t / T) * D - D / 2;
    return { min, max, T, a, z };
  }, [pair]);
}

export type CycloAxes = { x: string; y: string; intra?: "LEFT" | "RIGHT" };

function Plot({ pair, timeRef, pal, axes }: { pair: Pair; timeRef: React.MutableRefObject<number>; pal: Pal; axes: CycloAxes }) {
  const { min, max, T, a, z } = useScales(pair);

  const { points, colors, wall, curtain } = useMemo(() => {
    const left = new THREE.Color(pal.left);
    const right = new THREE.Color(pal.right);
    const even = new THREE.Color(pal.even);
    const pts: [number, number, number][] = [];
    const cols: [number, number, number][] = [];
    const wallPts: [number, number, number][] = [];
    for (let i = 0; i < pair.t.length; i++) {
      const x = a(pair.L[i]);
      const y = a(pair.R[i]);
      pts.push([x, y, z(pair.t[i])]);
      wallPts.push([x, y, -D / 2 + 0.002]);
      // Tint by which knee is bent more; fully tinted at a 20° difference.
      // Within one limb (thigh vs shank) the line takes that limb's colour.
      const d = pair.L[i] - pair.R[i];
      const k = Math.min(1, Math.abs(d) / 20);
      const c = axes.intra ? (axes.intra === "LEFT" ? left : right).clone() : even.clone().lerp(d > 0 ? left : right, k);
      cols.push([c.r, c.g, c.b]);
    }
    // The "asymmetry curtain": a translucent band from each moment down to the
    // symmetry line, so its height shows how far the two knees disagree.
    let curtain: THREE.BufferGeometry | null = null;
    if (!axes.intra) {
      const n = pts.length;
      const pos = new Float32Array(n * 2 * 3);
      const col = new Float32Array(n * 2 * 3);
      const idx: number[] = [];
      for (let i = 0; i < n; i++) {
        const [x, y, zz] = pts[i];
        const m = (x + y) / 2;
        pos.set([x, y, zz, m, m, zz], i * 6);
        col.set([...cols[i], ...cols[i]], i * 6);
        if (i < n - 1) {
          const k = i * 2;
          idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
        }
      }
      curtain = new THREE.BufferGeometry();
      curtain.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      curtain.setAttribute("color", new THREE.BufferAttribute(col, 3));
      curtain.setIndex(idx);
    }
    return { points: pts, colors: cols, wall: wallPts, curtain };
  }, [pair, pal, a, z, axes.intra]);

  const ticks = useMemo(() => {
    const out: number[] = [];
    for (let v = min; v <= max; v += 30) out.push(v);
    return out;
  }, [min, max]);
  const tTicks = useMemo(() => {
    const step = T > 120 ? 30 : T > 40 ? 10 : 5;
    const out: number[] = [];
    for (let v = 0; v <= T + 0.01; v += step) out.push(v);
    return out;
  }, [T]);

  const head = useRef<THREE.Mesh>(null);
  const slice = useRef<THREE.Group>(null);
  const dropX = useRef<THREE.Mesh>(null);
  const label = useRef<THREE.Group>(null);
  const labelText = useRef<HTMLSpanElement>(null);

  useFrame(() => {
    const t = Math.max(0, Math.min(T, timeRef.current));
    const i = Math.min(pair.t.length - 1, Math.round(t / pair.dt));
    const x = a(pair.L[i]);
    const y = a(pair.R[i]);
    const zz = z(pair.t[i]);
    head.current?.position.set(x, y, zz);
    slice.current?.position.set(0, 0, zz);
    if (dropX.current) {
      dropX.current.position.set(x, y, (zz + -D / 2) / 2);
      dropX.current.scale.set(1, 1, Math.max(0.001, zz + D / 2));
    }
    label.current?.position.set(x, y, zz);
    if (labelText.current) {
      labelText.current.textContent = axes.intra
        ? `thigh ${Math.round(pair.L[i])}°  shank ${Math.round(pair.R[i])}°`
        : `L ${Math.round(pair.L[i])}°  R ${Math.round(pair.R[i])}°`;
    }
  });

  const lo = -W / 2;
  const hi = W / 2;
  return (
    <group>
      {/* far wall: the 2D cyclogram plane */}
      <mesh position={[0, 0, -D / 2 - 0.004]}>
        <planeGeometry args={[W, W]} />
        <meshBasicMaterial color={pal.wall} transparent opacity={0.92} />
      </mesh>
      {ticks.map((v) => (
        <group key={`g${v}`}>
          <Line points={[[a(v), lo, -D / 2], [a(v), hi, -D / 2]]} color={pal.grid} lineWidth={1} />
          <Line points={[[lo, a(v), -D / 2], [hi, a(v), -D / 2]]} color={pal.grid} lineWidth={1} />
          <Line points={[[a(v), lo, -D / 2], [a(v), lo, D / 2]]} color={pal.grid} lineWidth={0.6} transparent opacity={0.6} />
          <Html zIndexRange={[20, 0]} position={[a(v), lo - 0.1, D / 2 + 0.05]} center className="cy-tick">{v}°</Html>
          <Html zIndexRange={[20, 0]} position={[lo - 0.12, a(v), -D / 2]} center className="cy-tick">{v}°</Html>
        </group>
      ))}
      {tTicks.map((v) => (
        <group key={`t${v}`}>
          <Line points={[[lo, lo, z(v)], [hi, lo, z(v)]]} color={pal.grid} lineWidth={0.6} transparent opacity={0.6} />
          <Html zIndexRange={[20, 0]} position={[hi + 0.14, lo, z(v)]} center className="cy-tick">{Math.round(v)} s</Html>
        </group>
      ))}

      {/* frame edges */}
      <Line points={[[lo, lo, D / 2], [hi, lo, D / 2], [hi, lo, -D / 2], [lo, lo, -D / 2], [lo, lo, D / 2], [lo, hi, D / 2], [lo, hi, -D / 2], [lo, lo, -D / 2]]}
        color={pal.faint} lineWidth={1} transparent opacity={0.55} />
      <Line points={[[hi, lo, -D / 2], [hi, hi, -D / 2], [lo, hi, -D / 2]]} color={pal.faint} lineWidth={1} transparent opacity={0.55} />

      {/* symmetry plane L = R */}
      {!axes.intra && (<>
      <mesh position={[(a(Math.max(min, 0)) + hi) / 2, (a(Math.max(min, 0)) + hi) / 2, 0]} quaternion={SYM_Q}>
        <planeGeometry args={[Math.SQRT2 * (hi - a(Math.max(min, 0))), D]} />
        <meshBasicMaterial color={pal.ink} transparent opacity={0.045} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <Line points={[[a(Math.max(min, 0)), a(Math.max(min, 0)), -D / 2 + 0.003], [hi, hi, -D / 2 + 0.003]]} color={pal.faint} lineWidth={1.2} dashed dashSize={0.06} gapSize={0.05} />
      <Html zIndexRange={[20, 0]} position={[hi - 0.25, hi - 0.08, -D / 2]} className="cy-sym">L = R</Html>
      </>)}

      {/* the 2D cyclogram on the wall, and the 3D trajectory */}
      <Line points={wall} color={pal.ink} lineWidth={1} transparent opacity={0.28} />
      {curtain && (
        <mesh geometry={curtain}>
          <meshBasicMaterial vertexColors transparent opacity={0.16} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      )}
      <Line points={points} vertexColors={colors} lineWidth={1.8} />

      {/* the moment being replayed */}
      <group ref={slice}>
        <Line points={[[lo, lo, 0], [hi, lo, 0], [hi, hi, 0], [lo, hi, 0], [lo, lo, 0]]} color={pal.ink} lineWidth={1} transparent opacity={0.35} />
      </group>
      <mesh ref={dropX} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.004, 0.004, 1, 6]} />
        <meshBasicMaterial color={pal.ink} transparent opacity={0.35} />
      </mesh>
      <mesh ref={head}>
        <sphereGeometry args={[0.045, 24, 24]} />
        <meshBasicMaterial color={pal.ink} />
      </mesh>
      <group ref={label}>
        <Html zIndexRange={[20, 0]} className="cy-head" position={[0.08, 0.08, 0]}><span ref={labelText} /></Html>
      </group>

      {/* axis names */}
      <Html zIndexRange={[20, 0]} position={[0, lo - 0.3, D / 2 + 0.05]} center className={`cy-axis ${axes.intra ? "" : "l"}`}>{axes.x}</Html>
      <Html zIndexRange={[20, 0]} position={[lo - 0.5, 0, -D / 2]} center className={`cy-axis cy-axis-v ${axes.intra ? "" : "r"}`}>{axes.y}</Html>
      <Html zIndexRange={[20, 0]} position={[hi + 0.5, lo, 0]} center className="cy-axis">Time</Html>
    </group>
  );
}

function CameraRig({ view }: { view: CycloView }) {
  const { camera } = useThree();
  const target = useMemo(() => new THREE.Vector3(...VIEWS[view]), [view]);
  const moving = useRef(true);
  const last = useRef(view);
  if (last.current !== view) { last.current = view; moving.current = true; }
  useFrame(() => {
    if (!moving.current) return;
    camera.position.lerp(target, 0.12);
    camera.lookAt(0, 0, 0);
    if (camera.position.distanceTo(target) < 0.01) moving.current = false;
  });
  return null;
}

export default function Cyclogram3D({ pair, timeRef, theme, view, axes }: {
  pair: Pair;
  axes: CycloAxes;
  timeRef: React.MutableRefObject<number>;
  theme: "light" | "dark";
  view: CycloView;
}) {
  const pal = cycloPalette(theme);
  return (
    <Canvas camera={{ position: VIEWS.oblique, fov: 32, near: 0.05, far: 60 }} dpr={[1, 2]} gl={{ antialias: true, alpha: true }}>
      <CameraRig view={view} />
      <OrbitControls enablePan={false} minDistance={3} maxDistance={11} makeDefault />
      <Plot pair={pair} timeRef={timeRef} pal={pal} axes={axes} />
    </Canvas>
  );
}
