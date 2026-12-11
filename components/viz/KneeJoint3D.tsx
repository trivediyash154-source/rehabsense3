"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { ContactShadows, Html, OrbitControls } from "@react-three/drei";
import { useMemo, useRef } from "react";
import * as THREE from "three";

/**
 * A schematic knee joint (femur, patella, tibia, fibula), close up. The tibia
 * swings through the exercise's target range at the exercise's pace; a fan
 * shows that range, and a line marks the deepest bend the involved knee
 * reached in the chosen test. Bones are simplified shapes, not anatomy.
 */
type Pal = { bone: string; bone2: string; target: string; measured: string; ink: string; muted: string };

function pal(theme: "light" | "dark", side: "LEFT" | "RIGHT"): Pal {
  const light = theme === "light";
  return {
    bone: light ? "#efe8dc" : "#d8d0c2",
    bone2: light ? "#e2d8c8" : "#bfb6a6",
    target: light ? "#167a55" : "#5cc99b",
    measured: side === "LEFT" ? (light ? "#2563eb" : "#6ea2ff") : (light ? "#d97706" : "#f2a65a"),
    ink: light ? "#0d1522" : "#e7ecf3",
    muted: light ? "#6b7689" : "#7b8698",
  };
}

function boneGeo(len: number, prof: [number, number][]) {
  const h = len / 2;
  const pts = [new THREE.Vector2(0, -h - 0.005), ...prof.map(([t, r]) => new THREE.Vector2(r, -h + t * len)), new THREE.Vector2(0, h + 0.005)];
  const g = new THREE.LatheGeometry(pts, 40);
  g.computeVertexNormals();
  return g;
}

const FEMUR = 0.62;
const TIBIA = 0.6;

function Joint({ range, period, measured, p, timeRef }: {
  range: [number, number]; period: number; measured: number | null; p: Pal; timeRef?: React.MutableRefObject<number>;
}) {
  const tibia = useRef<THREE.Group>(null);
  const patella = useRef<THREE.Mesh>(null);
  const label = useRef<HTMLSpanElement>(null);
  const femurG = useMemo(() => boneGeo(FEMUR, [[0, 0.03], [0.08, 0.026], [0.5, 0.024], [0.9, 0.03], [1, 0.034]]), []);
  const tibiaG = useMemo(() => boneGeo(TIBIA, [[0, 0.03], [0.1, 0.024], [0.6, 0.022], [0.9, 0.036], [1, 0.05]]), []);
  const fibulaG = useMemo(() => boneGeo(TIBIA * 0.85, [[0, 0.01], [0.5, 0.008], [1, 0.012]]), []);

  // Fans drawn in the plane of motion, starting from straight (pointing down).
  const fan = (from: number, to: number, r: number) => {
    const a = THREE.MathUtils.degToRad;
    return new THREE.RingGeometry(0, r, 64, 1, -Math.PI / 2 - a(to), a(Math.max(0.5, to - from)));
  };
  const targetFan = useMemo(() => fan(range[0], range[1], 0.42), [range]);
  const measuredLine = useMemo(() => {
    if (measured == null) return null;
    const a = THREE.MathUtils.degToRad(Math.max(0, Math.min(150, measured)));
    return new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0.002), new THREE.Vector3(-Math.sin(a) * 0.5, -Math.cos(a) * 0.5, 0.002)]);
  }, [measured]);

  useFrame(({ clock }) => {
    const t = timeRef ? timeRef.current : clock.elapsedTime;
    const ph = (1 - Math.cos((t * 2 * Math.PI) / Math.max(1, period))) / 2;
    const deg = range[0] + (range[1] - range[0]) * ph;
    if (tibia.current) tibia.current.rotation.z = -THREE.MathUtils.degToRad(deg);
    // The patella glides down the femur as the knee bends.
    if (patella.current) {
      const a = THREE.MathUtils.degToRad(deg * 0.55);
      patella.current.position.set(0.058 * Math.cos(a), 0.02 - 0.05 * Math.sin(a), 0);
      patella.current.rotation.z = -a;
    }
    if (label.current) label.current.textContent = `${Math.round(deg)}°`;
  });

  return (
    <group>
      {/* femur, pointing up from the knee */}
      <group position={[0, FEMUR / 2 + 0.03, 0]}>
        <mesh geometry={femurG} castShadow>
          <meshStandardMaterial color={p.bone} roughness={0.7} />
        </mesh>
      </group>
      {/* femoral condyles */}
      <mesh position={[0.005, 0.02, 0.03]} castShadow><sphereGeometry args={[0.048, 32, 32]} /><meshStandardMaterial color={p.bone} roughness={0.7} /></mesh>
      <mesh position={[0.005, 0.02, -0.03]} castShadow><sphereGeometry args={[0.046, 32, 32]} /><meshStandardMaterial color={p.bone} roughness={0.7} /></mesh>
      <mesh ref={patella} position={[0.058, 0.02, 0]} scale={[0.55, 1, 0.9]} castShadow>
        <sphereGeometry args={[0.032, 24, 24]} />
        <meshStandardMaterial color={p.bone2} roughness={0.6} />
      </mesh>

      {/* tibia + fibula, hinged at the knee */}
      <group ref={tibia}>
        <mesh position={[0, -0.05, 0]} scale={[1, 0.35, 1]} castShadow>
          <cylinderGeometry args={[0.062, 0.05, 0.06, 40]} />
          <meshStandardMaterial color={p.bone} roughness={0.7} />
        </mesh>
        <group position={[0, -TIBIA / 2 - 0.06, 0]}>
          <mesh geometry={tibiaG} castShadow><meshStandardMaterial color={p.bone} roughness={0.7} /></mesh>
        </group>
        <group position={[-0.03, -TIBIA * 0.45 - 0.08, -0.035]}>
          <mesh geometry={fibulaG} castShadow><meshStandardMaterial color={p.bone2} roughness={0.7} /></mesh>
        </group>
      </group>

      {/* target range fan and the measured deepest bend */}
      <mesh geometry={targetFan} position={[0, 0, 0.001]}>
        <meshBasicMaterial color={p.target} transparent opacity={0.16} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      {measuredLine && (
        <lineSegments geometry={measuredLine}>
          <lineBasicMaterial color={p.measured} />
        </lineSegments>
      )}
      <Html zIndexRange={[20, 0]} position={[-0.2, -0.2, 0]} center className="kj-now"><span ref={label} /></Html>
      <ContactShadows position={[0, -0.72, 0]} opacity={0.25} scale={1.6} blur={2.6} far={1} />
    </group>
  );
}

export default function KneeJoint3D({ range, period, measured, side, theme, timeRef }: {
  timeRef?: React.MutableRefObject<number>;
  range: [number, number];
  period: number;
  measured: number | null;
  side: "LEFT" | "RIGHT";
  theme: "light" | "dark";
}) {
  const p = pal(theme, side);
  return (
    <Canvas shadows camera={{ position: [0.55, 0.12, 2.05], fov: 34 }} dpr={[1, 2]} gl={{ antialias: true, alpha: true }}>
      <hemisphereLight args={["#ffffff", theme === "light" ? "#dde3ec" : "#0b0f16", theme === "light" ? 1 : 0.6]} />
      <directionalLight position={[1.5, 2, 2]} intensity={theme === "light" ? 1.6 : 1.2} castShadow />
      <directionalLight position={[-2, 0.5, -1]} intensity={0.35} />
      <group position={[0, 0.12, 0]}>
        <Joint range={range} period={period} measured={measured} p={p} timeRef={timeRef} />
      </group>
      <OrbitControls enablePan={false} minDistance={0.9} maxDistance={3} />
    </Canvas>
  );
}
