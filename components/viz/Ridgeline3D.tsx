"use client";

import { Canvas } from "@react-three/fiber";
import { Html, Line, OrbitControls } from "@react-three/drei";
import { useMemo } from "react";
import * as THREE from "three";

/**
 * Repetition shape across tests. Each row is one test: the mean knee-flexion
 * curve over one repetition (0–100 %), left and right, stacked front to back
 * from oldest to newest. Rows that grow taller show a deeper bend; left and
 * right curves that coincide show a symmetric repetition.
 */
export type CycleRow = { label: string; L: Float32Array | null; R: Float32Array | null };

const W = 2.4;
const H = 1.1;
const GAP = 0.42;

export default function Ridgeline3D({ rows, theme }: { rows: CycleRow[]; theme: "light" | "dark" }) {
  const c = theme === "light"
    ? { left: "#2563eb", right: "#d97706", grid: "#d5dce6", muted: "#6b7689" }
    : { left: "#6ea2ff", right: "#f2a65a", grid: "#263042", muted: "#7b8698" };
  const max = useMemo(() => {
    let m = 30;
    rows.forEach((r) => [r.L, r.R].forEach((a) => a?.forEach((v) => { if (v > m) m = v; })));
    return Math.ceil(m / 30) * 30;
  }, [rows]);
  const depth = Math.max(1, rows.length - 1) * GAP;
  const x = (k: number) => (k / 100) * W - W / 2;
  const y = (v: number) => (Math.max(0, Math.min(max, v)) / max) * H;
  const z = (i: number) => i * GAP - depth / 2;

  const shapes = useMemo(() => rows.map((r, i) => {
    const mk = (a: Float32Array | null, color: string) => {
      if (!a) return null;
      const pts: [number, number, number][] = [];
      const shape = new THREE.Shape();
      shape.moveTo(x(0), 0);
      for (let k = 0; k <= 100; k++) {
        pts.push([x(k), y(a[k]), z(i)]);
        shape.lineTo(x(k), y(a[k]));
      }
      shape.lineTo(x(100), 0);
      shape.closePath();
      return { pts, geo: new THREE.ShapeGeometry(shape, 1), color };
    };
    return { L: mk(r.L, c.left), R: mk(r.R, c.right) };
  }), [rows, c.left, c.right, max]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Canvas camera={{ position: [-2.0, 1.55, 2.85], fov: 34 }} dpr={[1, 2]} gl={{ antialias: true, alpha: true }}>
      <group position={[0, -0.55, 0]}>
        {/* floor grid and angle guides */}
        {[0, 25, 50, 75, 100].map((k) => (
          <Line key={k} points={[[x(k), 0, -depth / 2 - 0.2], [x(k), 0, depth / 2 + 0.2]]} color={c.grid} lineWidth={1} />
        ))}
        {[30, 60, 90, 120, 150].filter((v) => v <= max).map((v) => (
          <group key={v}>
            <Line points={[[x(0), y(v), -depth / 2 - 0.2], [x(0), y(v), depth / 2 + 0.2]]} color={c.grid} lineWidth={0.8} transparent opacity={0.7} />
            <Html zIndexRange={[20, 0]} position={[x(0) - 0.08, y(v), depth / 2 + 0.2]} center className="cy-tick">{v}°</Html>
          </group>
        ))}
        {[0, 50, 100].map((k) => (
          <Html zIndexRange={[20, 0]} key={`k${k}`} position={[x(k), -0.08, depth / 2 + 0.3]} center className="cy-tick">{k}%</Html>
        ))}
        <Html zIndexRange={[20, 0]} position={[0, -0.22, depth / 2 + 0.38]} center className="cy-axis">One repetition, start to finish</Html>

        {shapes.map((s, i) => (
          <group key={i}>
            {s.R && (
              <>
                <mesh geometry={s.R.geo} position={[0, 0, z(i) - 0.004]}>
                  <meshBasicMaterial color={s.R.color} transparent opacity={0.12} side={THREE.DoubleSide} depthWrite={false} />
                </mesh>
                <Line points={s.R.pts} color={s.R.color} lineWidth={2.2} />
              </>
            )}
            {s.L && (
              <>
                <mesh geometry={s.L.geo} position={[0, 0, z(i) + 0.004]}>
                  <meshBasicMaterial color={s.L.color} transparent opacity={0.12} side={THREE.DoubleSide} depthWrite={false} />
                </mesh>
                <Line points={s.L.pts} color={s.L.color} lineWidth={2.2} />
              </>
            )}
            <Html zIndexRange={[20, 0]} position={[x(100) + 0.12, 0, z(i)]} className="rl-label">{rows[i].label}</Html>
          </group>
        ))}
      </group>
      <OrbitControls enablePan={false} minDistance={2.5} maxDistance={9} />
    </Canvas>
  );
}
