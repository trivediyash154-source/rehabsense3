"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { Html, Line, OrbitControls, RoundedBox } from "@react-three/drei";
import { useMemo, useRef } from "react";
import * as THREE from "three";

/**
 * How one knee module measures: an X-ray view of a leg with the femur and
 * tibia inside, the thigh IMU (0x69) and shank IMU (0x68) with their own
 * axes, the heel force pad, and the ESP32 they talk to. The leg bends slowly
 * and the two segment tilts are drawn from vertical, so the derived knee
 * angle (θ thigh + θ shank) can be read off the picture. Illustrative only.
 */

const THIGH = 0.46;
const SHANK = 0.44;
const HIP: [number, number, number] = [0, 1.02, 0];

type Pal = { skin: string; edge: string; bone: string; ink: string; muted: string; thigh: string; shank: string; force: string; board: string; floor: string };

const PAL: Record<"light" | "dark", Pal> = {
  light: { skin: "#dbe4f3", edge: "#7d8aa3", bone: "#f4efe6", ink: "#0d1522", muted: "#6b7689", thigh: "#2563eb", shank: "#d97706", force: "#167a55", board: "#1f2937", floor: "#e9edf3" },
  dark: { skin: "#2a3a55", edge: "#7d8aa3", bone: "#d9d2c5", ink: "#e7ecf3", muted: "#7b8698", thigh: "#6ea2ff", shank: "#f2a65a", force: "#5cc99b", board: "#0b1220", floor: "#121925" },
};

function lathe(len: number, prof: [number, number][]) {
  const h = len / 2;
  const pts = [new THREE.Vector2(0, -h - 0.01), ...prof.map(([t, r]) => new THREE.Vector2(r, -h + t * len)), new THREE.Vector2(0, h + 0.01)];
  const g = new THREE.LatheGeometry(pts, 36);
  g.computeVertexNormals();
  return g;
}

function Axes({ size = 0.09 }: { size?: number }) {
  return (
    <group>
      <Line points={[[0, 0, 0], [size, 0, 0]]} color="#e11d48" lineWidth={2} />
      <Line points={[[0, 0, 0], [0, size, 0]]} color="#16a34a" lineWidth={2} />
      <Line points={[[0, 0, 0], [0, 0, size]]} color="#2563eb" lineWidth={2} />
    </group>
  );
}

function Rig({ theme, force }: { theme: "light" | "dark"; force: boolean }) {
  const p = PAL[theme];
  const thigh = useRef<THREE.Group>(null);
  const shank = useRef<THREE.Group>(null);
  const pad = useRef<THREE.MeshStandardMaterial>(null);
  const arcThigh = useRef<THREE.Mesh>(null);
  const arcShank = useRef<THREE.Mesh>(null);
  const readout = useRef<HTMLSpanElement>(null);

  const thighSkin = useMemo(() => lathe(THIGH, [[0, 0.05], [0.25, 0.058], [0.7, 0.074], [1, 0.07]]), []);
  const shankSkin = useMemo(() => lathe(SHANK, [[0, 0.034], [0.35, 0.042], [0.72, 0.056], [1, 0.05]]), []);
  const femur = useMemo(() => lathe(THIGH * 0.92, [[0, 0.03], [0.06, 0.016], [0.9, 0.014], [1, 0.022]]), []);
  const tibia = useMemo(() => lathe(SHANK * 0.9, [[0, 0.02], [0.08, 0.012], [0.88, 0.014], [1, 0.03]]), []);
  const thighEdges = useMemo(() => new THREE.EdgesGeometry(thighSkin, 22), [thighSkin]);
  const shankEdges = useMemo(() => new THREE.EdgesGeometry(shankSkin, 22), [shankSkin]);
  // Quarter-circle fans; drawRange reveals as many 1.875° steps as the angle needs.
  const arcA = useMemo(() => new THREE.RingGeometry(0.0, 0.16, 48, 1, 0, Math.PI / 2), []);
  const arcB = useMemo(() => new THREE.RingGeometry(0.0, 0.14, 48, 1, 0, Math.PI / 2), []);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    // An easy half-squat cycle: thigh leans forward, shank leans back.
    const phase = (1 - Math.cos((t * 2 * Math.PI) / 5)) / 2;
    const th = phase * 38;
    const sh = phase * 26;
    if (thigh.current) thigh.current.rotation.z = THREE.MathUtils.degToRad(th);
    if (shank.current) shank.current.rotation.z = -THREE.MathUtils.degToRad(th + sh);
    if (pad.current) pad.current.emissiveIntensity = force ? 0.25 + phase * 0.9 : 0.15;
    const steps = (deg: number) => Math.max(0, Math.round(deg / 1.875)) * 6;
    arcA.setDrawRange(0, steps(th));
    arcB.setDrawRange(0, steps(sh));
    const r = THREE.MathUtils.degToRad;
    if (arcThigh.current) arcThigh.current.rotation.z = -Math.PI / 2;
    if (arcShank.current) {
      arcShank.current.position.set(HIP[0] + THIGH * Math.sin(r(th)), HIP[1] - THIGH * Math.cos(r(th)), 0.002);
      arcShank.current.rotation.z = -Math.PI / 2 - r(sh);
    }
    if (readout.current) readout.current.textContent = `θ thigh ${th.toFixed(0)}°  +  θ shank ${sh.toFixed(0)}°  =  knee ${(th + sh).toFixed(0)}°`;
  });

  const skinMat = <meshPhysicalMaterial color={p.skin} transparent opacity={0.22} roughness={0.3} depthWrite={false} side={THREE.DoubleSide} />;
  const boneMat = <meshStandardMaterial color={p.bone} roughness={0.75} />;

  return (
    <group>
      {/* floor and vertical reference */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <ringGeometry args={[0.36, 0.38, 64]} />
        <meshBasicMaterial color={p.muted} transparent opacity={0.35} />
      </mesh>
      <Line points={[[HIP[0], HIP[1] + 0.12, 0], [HIP[0], 0.02, 0]]} color={p.muted} lineWidth={1} dashed dashSize={0.03} gapSize={0.025} />

      {/* ESP32 board at the hip */}
      <group position={[HIP[0] - 0.02, HIP[1] + 0.1, 0.09]}>
        <RoundedBox args={[0.16, 0.1, 0.018]} radius={0.006} smoothness={3}>
          <meshStandardMaterial color={p.board} roughness={0.5} metalness={0.2} />
        </RoundedBox>
        <mesh position={[0.02, 0, 0.011]}>
          <boxGeometry args={[0.07, 0.05, 0.006]} />
          <meshStandardMaterial color="#9ca3af" metalness={0.8} roughness={0.3} />
        </mesh>
        <Html zIndexRange={[20, 0]} position={[0.1, 0.06, 0]} className="rig-label"><b>ESP32</b> 100 Hz, I²C bus</Html>
      </group>

      {/* thigh: hinged at the hip */}
      <group ref={thigh} position={HIP}>
        <group position={[0, -THIGH / 2, 0]}>
          <mesh geometry={thighSkin}>{skinMat}</mesh>
          <lineSegments geometry={thighEdges}><lineBasicMaterial color={p.edge} transparent opacity={0.25} /></lineSegments>
          <mesh geometry={femur}>{boneMat}</mesh>
          {/* thigh IMU on the front */}
          <group position={[0.078, -0.08, 0]} rotation={[0, Math.PI / 2, 0]}>
            <RoundedBox args={[0.06, 0.07, 0.022]} radius={0.006}>
              <meshStandardMaterial color={p.thigh} roughness={0.35} />
            </RoundedBox>
            <group position={[0, 0, 0.02]}><Axes /></group>
            <Html zIndexRange={[20, 0]} position={[0.07, 0.04, 0]} className="rig-label t"><b>Thigh IMU</b> MPU6050, 0x69</Html>
          </group>
        </group>

        {/* shank: hinged at the knee */}
        <group ref={shank} position={[0, -THIGH, 0]}>
          <mesh>
            <sphereGeometry args={[0.03, 24, 24]} />
            <meshStandardMaterial color={p.bone} roughness={0.6} />
          </mesh>
          <mesh position={[0.045, 0.01, 0]} scale={[0.6, 1.25, 1]}>
            <sphereGeometry args={[0.022, 20, 20]} />
            <meshStandardMaterial color={p.bone} roughness={0.6} />
          </mesh>
          <group position={[0, -SHANK / 2, 0]}>
            <mesh geometry={shankSkin}>{skinMat}</mesh>
            <lineSegments geometry={shankEdges}><lineBasicMaterial color={p.edge} transparent opacity={0.25} /></lineSegments>
            <mesh geometry={tibia}>{boneMat}</mesh>
            <group position={[0.058, 0.1, 0]} rotation={[0, Math.PI / 2, 0]}>
              <RoundedBox args={[0.06, 0.07, 0.022]} radius={0.006}>
                <meshStandardMaterial color={p.shank} roughness={0.35} />
              </RoundedBox>
              <group position={[0, 0, 0.02]}><Axes /></group>
              <Html zIndexRange={[20, 0]} position={[0.07, 0.03, 0]} className="rig-label s"><b>Shank IMU</b> MPU6050, 0x68</Html>
            </group>
          </group>
          {/* foot with the heel pad */}
          <group position={[0, -SHANK, 0]}>
            <RoundedBox args={[0.22, 0.05, 0.08]} radius={0.02} position={[0.06, -0.03, 0]}>
              <meshPhysicalMaterial color={p.skin} transparent opacity={0.35} roughness={0.4} />
            </RoundedBox>
            <mesh position={[-0.02, -0.058, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <circleGeometry args={[0.03, 32]} />
              <meshStandardMaterial ref={pad} color={p.force} emissive={p.force} emissiveIntensity={0.4} />
            </mesh>
            <Html zIndexRange={[20, 0]} position={[-0.04, -0.09, 0.05]} className="rig-label f"><b>Heel FSR</b> GPIO34, 10 kΩ divider</Html>
          </group>
        </group>
      </group>

      {/* segment tilts from vertical, drawn in the fixed frame */}
      <mesh ref={arcThigh} geometry={arcA} position={[HIP[0], HIP[1], 0.002]}>
        <meshBasicMaterial color={p.thigh} transparent opacity={0.28} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <mesh ref={arcShank} geometry={arcB}>
        <meshBasicMaterial color={p.shank} transparent opacity={0.32} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>

      <Html zIndexRange={[20, 0]} position={[-0.05, 1.3, 0]} center className="rig-formula"><span ref={readout} /></Html>
    </group>
  );
}

export default function SensorRig({ theme, force = true }: { theme: "light" | "dark"; force?: boolean }) {
  return (
    <Canvas camera={{ position: [1.05, 0.3, 2.45], fov: 32 }} dpr={[1, 2]} gl={{ antialias: true, alpha: true }}>
      <hemisphereLight args={["#ffffff", theme === "light" ? "#d9e0ea" : "#0b0f16", theme === "light" ? 1.1 : 0.7]} />
      <directionalLight position={[2, 3, 2]} intensity={theme === "light" ? 1.4 : 1.1} />
      <directionalLight position={[-2, 1, -1]} intensity={0.4} />
      <group position={[0, -0.6, 0]}>
        <Rig theme={theme} force={force} />
      </group>
      <OrbitControls enablePan={false} minDistance={1.3} maxDistance={4.5} target={[0, -0.02, 0]} />
    </Canvas>
  );
}
