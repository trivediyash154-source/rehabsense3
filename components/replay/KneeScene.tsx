"use client";

import { useEffect, useMemo, useRef, type MutableRefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, Environment, Grid, Html, Lightformer, OrbitControls, RoundedBox } from "@react-three/drei";
import { Bloom, EffectComposer } from "@react-three/postprocessing";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { sampleLeg, type LegMotion } from "@/lib/api/replay";

/**
 * Two legs in 3D, driven by recorded knee data.
 *
 * Each leg stands on its own foot. The shank leans forward by its recorded
 * tilt and the thigh leans back by its recorded tilt, so the knee bends by
 * exactly the recorded knee angle and the hip drops as it would in a squat.
 * The pelvis joins the two hips: when one knee bends less than the other the
 * pelvis tilts, which is the asymmetry made visible. A leg without a
 * recording stands straight and grey.
 *
 * Nothing is smoothed or invented beyond linear interpolation between the
 * stored 10 Hz trace samples.
 */

export type CameraView = "side" | "front" | "three-quarter";
type Side = "LEFT" | "RIGHT";

const THIGH = 0.46;
const SHANK = 0.44;
const ANKLE_Y = 0.075;
const HIP_X = 0.13;
const CLAMP_SHANK: [number, number] = [-50, 130];
const CLAMP_THIGH: [number, number] = [-50, 140];
const TRAIL = 70;

const VIEWS: Record<CameraView, [number, number, number]> = {
  side: [2.7, 0.95, 0.2],
  front: [0.05, 1.05, 2.8],
  "three-quarter": [2.05, 1.3, 2.05],
};

export type ScenePalette = { left: string; right: string; idle: string; bone: string; floor: string; grid: string; ink: string };

export function scenePalette(theme: "light" | "dark"): ScenePalette {
  return theme === "light"
    ? { left: "#2350ff", right: "#e8166b", idle: "#aab4d4", bone: "#f6f8ff", floor: "#e6ecf8", grid: "#b9c6e6", ink: "#0d1433" }
    : { left: "#5b93ff", right: "#ff63ad", idle: "#4a5384", bone: "#e9edff", floor: "#070a1c", grid: "#2a3370", ink: "#f3f5ff" };
}

const clamp = (v: number, [lo, hi]: [number, number]) => Math.min(hi, Math.max(lo, v));
const DEG = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);

/** Point a capsule (built along +Y) from a to b. */
function placeSegment(mesh: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(UP, dir.normalize());
  mesh.scale.set(1, len / mesh.userData.baseLength, 1);
}

type LegPose = { ankle: THREE.Vector3; knee: THREE.Vector3; hip: THREE.Vector3; kneeDeg: number | null };

function pose(side: Side, motion: LegMotion | undefined, time: number): LegPose {
  const x = side === "LEFT" ? HIP_X : -HIP_X;
  const ankle = new THREE.Vector3(x, ANKLE_Y, 0);
  if (!motion) {
    const knee = ankle.clone().add(new THREE.Vector3(0, SHANK, 0));
    return { ankle, knee, hip: knee.clone().add(new THREE.Vector3(0, THIGH, 0)), kneeDeg: null };
  }
  const s = sampleLeg(motion, time);
  const sh = clamp(s.shank, CLAMP_SHANK) * DEG;
  const th = clamp(s.thigh, CLAMP_THIGH) * DEG;
  const knee = ankle.clone().add(new THREE.Vector3(0, Math.cos(sh) * SHANK, Math.sin(sh) * SHANK));
  const hip = knee.clone().add(new THREE.Vector3(0, Math.cos(th) * THIGH, -Math.sin(th) * THIGH));
  return { ankle, knee, hip, kneeDeg: s.knee };
}

function Leg({ side, motion, timeRef, palette, operated, poses }: {
  side: Side;
  motion?: LegMotion;
  timeRef: MutableRefObject<number>;
  palette: ScenePalette;
  operated: boolean;
  poses: MutableRefObject<Record<Side, LegPose | null>>;
}) {
  const color = motion ? (side === "LEFT" ? palette.left : palette.right) : palette.idle;
  const thigh = useRef<THREE.Mesh>(null);
  const shank = useRef<THREE.Mesh>(null);
  const knee = useRef<THREE.Mesh>(null);
  const hip = useRef<THREE.Mesh>(null);
  const foot = useRef<THREE.Group>(null);
  const thighPod = useRef<THREE.Group>(null);
  const shankPod = useRef<THREE.Group>(null);
  const arc = useRef<THREE.Mesh>(null);
  const label = useRef<HTMLDivElement>(null);
  const labelAnchor = useRef<THREE.Group>(null);
  const trailGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(TRAIL * 3), 3));
    g.setDrawRange(0, 0);
    return g;
  }, []);
  const trail = useRef<THREE.Vector3[]>([]);
  const frame = useRef(0);
  const arcGeo = useMemo(() => new THREE.RingGeometry(0.075, 0.093, 64, 1, 0, Math.PI), []);

  useFrame(() => {
    const p = pose(side, motion, timeRef.current);
    poses.current[side] = p;
    if (thigh.current) placeSegment(thigh.current, p.knee, p.hip);
    if (shank.current) placeSegment(shank.current, p.ankle, p.knee);
    knee.current?.position.copy(p.knee);
    hip.current?.position.copy(p.hip);
    foot.current?.position.set(p.ankle.x, 0.035, 0.07);
    // Sensor pods sit on the front of each segment, a third of the way down.
    for (const [pod, a, b] of [[thighPod.current, p.hip, p.knee], [shankPod.current, p.knee, p.ankle]] as const) {
      if (!pod) continue;
      const dir = new THREE.Vector3().subVectors(b, a);
      pod.position.copy(a).addScaledVector(dir, 0.42);
      pod.quaternion.setFromUnitVectors(UP, dir.clone().normalize().negate());
      pod.translateZ(0.06);
    }
    // Knee arc between the thigh's line and the shank, in the leg's plane.
    if (arc.current) {
      const d1 = new THREE.Vector3().subVectors(p.knee, p.hip).normalize();
      const d2 = new THREE.Vector3().subVectors(p.ankle, p.knee).normalize();
      const a1 = Math.atan2(d1.y, d1.z);
      const a2 = Math.atan2(d2.y, d2.z);
      let diff = a2 - a1;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;
      const start = diff >= 0 ? a1 : a2;
      const segs = Math.round((Math.abs(diff) / Math.PI) * 64);
      arc.current.position.copy(p.knee);
      arc.current.rotation.set(0, -Math.PI / 2, 0);
      arc.current.rotateZ(start);
      arcGeo.setDrawRange(0, segs * 6);
      arc.current.visible = motion != null && segs > 1;
    }
    if (labelAnchor.current) labelAnchor.current.position.copy(p.knee).add(new THREE.Vector3(0, 0.02, 0.16));
    if (label.current) {
      label.current.textContent = p.kneeDeg == null ? "" : `${Math.round(p.kneeDeg)}°`;
    }
    // Knee trail: where the knee has been over the last few seconds.
    frame.current += 1;
    if (motion && frame.current % 2 === 0) {
      trail.current.push(p.knee.clone());
      if (trail.current.length > TRAIL) trail.current.shift();
      const pos = trailGeo.getAttribute("position") as THREE.BufferAttribute;
      trail.current.forEach((v, i) => pos.setXYZ(i, v.x, v.y, v.z));
      pos.needsUpdate = true;
      trailGeo.setDrawRange(0, trail.current.length);
    }
  });

  const glow = operated ? 0.55 : 0.28;
  return (
    <group>
      <mesh ref={thigh} castShadow userData={{ baseLength: THIGH }}>
        <capsuleGeometry args={[0.058, THIGH - 0.04, 8, 20]} />
        <meshPhysicalMaterial color={color} emissive={color} emissiveIntensity={glow} roughness={0.28}
          metalness={0.1} clearcoat={1} clearcoatRoughness={0.25} transparent opacity={0.94} />
      </mesh>
      <mesh ref={shank} castShadow userData={{ baseLength: SHANK }}>
        <capsuleGeometry args={[0.048, SHANK - 0.04, 8, 20]} />
        <meshPhysicalMaterial color={color} emissive={color} emissiveIntensity={glow * 0.85} roughness={0.3}
          metalness={0.1} clearcoat={1} clearcoatRoughness={0.25} transparent opacity={0.94} />
      </mesh>
      <mesh ref={knee} castShadow>
        <sphereGeometry args={[0.066, 32, 32]} />
        <meshStandardMaterial color={palette.bone} roughness={0.35} emissive={color} emissiveIntensity={0.18} />
      </mesh>
      <mesh ref={hip}>
        <sphereGeometry args={[0.07, 32, 32]} />
        <meshStandardMaterial color={palette.bone} roughness={0.4} />
      </mesh>
      <group ref={foot}>
        <RoundedBox args={[0.1, 0.07, 0.25]} radius={0.03} smoothness={4} castShadow>
          <meshStandardMaterial color={palette.bone} roughness={0.5} />
        </RoundedBox>
      </group>
      {motion &&
        [thighPod, shankPod].map((ref, i) => (
          <group key={i} ref={ref}>
            <RoundedBox args={[0.07, 0.09, 0.024]} radius={0.01} smoothness={3}>
              <meshStandardMaterial color="#0c1030" roughness={0.3} metalness={0.4} />
            </RoundedBox>
            <mesh position={[0, 0.025, 0.014]}>
              <sphereGeometry args={[0.009, 12, 12]} />
              <meshBasicMaterial color={color} toneMapped={false} />
            </mesh>
          </group>
        ))}
      <mesh ref={arc} geometry={arcGeo}>
        <meshBasicMaterial color={color} transparent opacity={0.85} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      {motion && (
        <line>
          <primitive object={trailGeo} attach="geometry" />
          <lineBasicMaterial color={color} transparent opacity={0.5} />
        </line>
      )}
      {motion && (
        <group ref={labelAnchor}>
          <Html center distanceFactor={1.6} zIndexRange={[20, 0]}>
            <div ref={label} className={`kz-label kz-label-${side.toLowerCase()}`} />
          </Html>
        </group>
      )}
    </group>
  );
}

function Pelvis({ poses, palette }: { poses: MutableRefObject<Record<Side, LegPose | null>>; palette: ScenePalette }) {
  const bar = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const l = poses.current.LEFT;
    const r = poses.current.RIGHT;
    if (!l || !r) return;
    if (bar.current) placeSegment(bar.current, l.hip, r.hip);
  });
  return (
    <group>
      <mesh ref={bar} userData={{ baseLength: 2 * HIP_X }} castShadow>
        <capsuleGeometry args={[0.06, 2 * HIP_X, 8, 16]} />
        <meshStandardMaterial color={palette.bone} roughness={0.45} />
      </mesh>
    </group>
  );
}

function CameraRig({ view, autoRotate }: { view: CameraView; autoRotate: boolean }) {
  const controls = useRef<OrbitControlsImpl>(null);
  const { camera } = useThree();
  const goal = useRef(new THREE.Vector3(...VIEWS[view]));
  const flying = useRef(true);
  useEffect(() => {
    goal.current.set(...VIEWS[view]);
    flying.current = true;
  }, [view]);
  useFrame(() => {
    if (!flying.current) return;
    camera.position.lerp(goal.current, 0.08);
    controls.current?.update();
    if (camera.position.distanceTo(goal.current) < 0.01) flying.current = false;
  });
  return (
    <OrbitControls ref={controls} target={[0, 0.58, 0]} enablePan={false} minDistance={1.1} maxDistance={5}
      maxPolarAngle={Math.PI * 0.53} enableDamping autoRotate={autoRotate} autoRotateSpeed={0.6}
      onStart={() => { flying.current = false; }} />
  );
}

export default function KneeScene({ legs, timeRef, operated, theme, view = "three-quarter", autoRotate = false, bloom = true }: {
  legs: Partial<Record<Side, LegMotion>>;
  timeRef: MutableRefObject<number>;
  operated: Side | null;
  theme: "light" | "dark";
  view?: CameraView;
  autoRotate?: boolean;
  bloom?: boolean;
}) {
  const palette = scenePalette(theme);
  const poses = useRef<Record<Side, LegPose | null>>({ LEFT: null, RIGHT: null });
  return (
    <Canvas shadows dpr={[1, 2]} camera={{ position: VIEWS[view], fov: 38, near: 0.05, far: 40 }}
      gl={{ antialias: true, alpha: true }}
      fallback={<div className="kz-fallback">This browser cannot draw 3D (WebGL is off).</div>}>
      <ambientLight intensity={theme === "light" ? 0.7 : 0.35} />
      <directionalLight position={[2.5, 4, 2]} intensity={theme === "light" ? 1.6 : 1.1} castShadow
        shadow-mapSize={[1024, 1024]} />
      <pointLight position={[1.5, 0.8, 1]} intensity={4} color={palette.left} distance={5} />
      <pointLight position={[-1.5, 0.8, 1]} intensity={4} color={palette.right} distance={5} />
      <Environment resolution={128}>
        <Lightformer form="rect" intensity={2.2} position={[0, 3, 2]} scale={[6, 2, 1]} />
        <Lightformer form="rect" intensity={1.2} color={palette.left} position={[3, 1, 0]} rotation-y={-Math.PI / 2} scale={[3, 2, 1]} />
        <Lightformer form="rect" intensity={1.2} color={palette.right} position={[-3, 1, 0]} rotation-y={Math.PI / 2} scale={[3, 2, 1]} />
      </Environment>
      <Leg side="LEFT" motion={legs.LEFT} timeRef={timeRef} palette={palette} operated={operated === "LEFT"} poses={poses} />
      <Leg side="RIGHT" motion={legs.RIGHT} timeRef={timeRef} palette={palette} operated={operated === "RIGHT"} poses={poses} />
      <Pelvis poses={poses} palette={palette} />
      <Grid position={[0, 0, 0]} args={[6, 6]} cellSize={0.1} cellThickness={0.6} sectionSize={0.5}
        sectionThickness={1.1} cellColor={palette.grid} sectionColor={palette.left} fadeDistance={4}
        fadeStrength={1.6} infiniteGrid />
      <ContactShadows position={[0, 0.001, 0]} opacity={theme === "light" ? 0.32 : 0.55} scale={3} blur={2.4} far={1.4} />
      <CameraRig view={view} autoRotate={autoRotate} />
      {bloom && theme === "dark" && (
        <EffectComposer>
          <Bloom luminanceThreshold={0.55} intensity={0.85} mipmapBlur />
        </EffectComposer>
      )}
    </Canvas>
  );
}
