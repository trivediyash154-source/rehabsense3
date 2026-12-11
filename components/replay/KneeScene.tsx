"use client";

import { useEffect, useMemo, useRef, type MutableRefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, Environment, Html, Lightformer, OrbitControls, RoundedBox } from "@react-three/drei";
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

export type ScenePalette = {
  left: string; right: string; idle: string; bone: string; floor: string; grid: string; ink: string; skin: string; cloth: string;
};

export function scenePalette(theme: "light" | "dark"): ScenePalette {
  return theme === "light"
    ? { left: "#2563eb", right: "#d97706", idle: "#b9c1ce", bone: "#ffffff", floor: "#ffffff", grid: "#d5dce6", ink: "#0d1522", skin: "#eef1f5", cloth: "#2c3442" }
    : { left: "#6ea2ff", right: "#f2a65a", idle: "#465062", bone: "#e7ecf3", floor: "#121925", grid: "#263042", ink: "#e7ecf3", skin: "#c9d1dd", cloth: "#1b2230" };
}

const clamp = (v: number, [lo, hi]: [number, number]) => Math.min(hi, Math.max(lo, v));

/** A limb shaped like a leg: a lathe profile along +Y, centred on 0, closed at both ends. */
function limbGeometry(length: number, radii: [number, number][]) {
  const h = length / 2;
  const pts = [new THREE.Vector2(0, -h - 0.012)];
  for (const [t, r] of radii) pts.push(new THREE.Vector2(r, -h + t * length));
  pts.push(new THREE.Vector2(0, h + 0.012));
  const g = new THREE.LatheGeometry(pts, 40);
  g.computeVertexNormals();
  return g;
}
// (position along the segment from its lower end, radius)
const THIGH_PROFILE: [number, number][] = [[0, 0.03], [0.04, 0.05], [0.2, 0.054], [0.55, 0.066], [0.85, 0.074], [0.97, 0.064], [1, 0.04]];
const SHANK_PROFILE: [number, number][] = [[0, 0.026], [0.05, 0.034], [0.3, 0.038], [0.62, 0.054], [0.8, 0.052], [0.96, 0.046], [1, 0.03]];
const THIGH_STRAP_R = 0.067;
const SHANK_STRAP_R = 0.05;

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

function Leg({ side, motion, timeRef, palette, operated, poses, labels }: {
  labels: boolean;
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
  const arcGeo = useMemo(() => new THREE.RingGeometry(0.105, 0.118, 64, 1, 0, Math.PI), []);
  const fanGeo = useMemo(() => new THREE.RingGeometry(0.0, 0.105, 64, 1, 0, Math.PI), []);
  const fan = useRef<THREE.Mesh>(null);

  useFrame(() => {
    const p = pose(side, motion, timeRef.current);
    poses.current[side] = p;
    if (thigh.current) placeSegment(thigh.current, p.knee, p.hip);
    if (shank.current) placeSegment(shank.current, p.ankle, p.knee);
    knee.current?.position.copy(p.knee);
    hip.current?.position.copy(p.hip);
    foot.current?.position.set(p.ankle.x, 0.035, 0.07);
    // Sensor straps wrap each segment just above and below the knee; the
    // pod sits on the front of the strap, as on the real legs.
    for (const [pod, a, b, at] of [[thighPod.current, p.knee, p.hip, 0.3], [shankPod.current, p.knee, p.ankle, 0.3]] as const) {
      if (!pod) continue;
      const dir = new THREE.Vector3().subVectors(b, a);
      pod.position.copy(a).addScaledVector(dir, at);
      const axis = dir.clone().normalize();
      // Torus axis (local Z) along the segment, local Y pointing forward (+Z world).
      const fwd = new THREE.Vector3(0, 0, 1).projectOnPlane(axis).normalize();
      const m = new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(fwd, axis), fwd, axis);
      pod.quaternion.setFromRotationMatrix(m);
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
      if (fan.current) {
        fan.current.position.copy(arc.current.position);
        fan.current.quaternion.copy(arc.current.quaternion);
        fanGeo.setDrawRange(0, segs * 6);
        fan.current.visible = arc.current.visible;
      }
    }
    if (labelAnchor.current) labelAnchor.current.position.copy(p.knee).add(new THREE.Vector3(side === "LEFT" ? 0.07 : -0.07, 0.05, 0.17));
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

  const tint = useMemo(() => new THREE.Color(palette.skin).lerp(new THREE.Color(color), motion ? 0.28 : 0.1), [palette.skin, color, motion]);
  const thighGeo = useMemo(() => limbGeometry(THIGH, THIGH_PROFILE), []);
  const shankGeo = useMemo(() => limbGeometry(SHANK, SHANK_PROFILE), []);
  const skin = (
    <meshPhysicalMaterial color={tint} roughness={0.5} metalness={0} clearcoat={0.35} clearcoatRoughness={0.5}
      sheen={0.8} sheenColor={color} sheenRoughness={0.6} />
  );
  return (
    <group>
      <mesh ref={thigh} castShadow receiveShadow userData={{ baseLength: THIGH }} geometry={thighGeo}>{skin}</mesh>
      <mesh ref={shank} castShadow receiveShadow userData={{ baseLength: SHANK }} geometry={shankGeo}>{skin}</mesh>
      <mesh ref={knee} castShadow>
        <sphereGeometry args={[0.05, 32, 32]} />
        <meshPhysicalMaterial color={color} emissive={color} emissiveIntensity={operated ? 0.55 : 0.3} roughness={0.25} clearcoat={1} />
      </mesh>
      {motion && operated && <KneeHalo kneeRef={knee} color={color} />}
      <mesh ref={hip}>
        <sphereGeometry args={[0.066, 32, 32]} />
        <meshStandardMaterial color={palette.cloth} roughness={0.7} />
      </mesh>
      <group ref={foot}>
        <RoundedBox args={[0.095, 0.07, 0.24]} radius={0.034} smoothness={5} castShadow>
          <meshStandardMaterial color={palette.cloth} roughness={0.55} />
        </RoundedBox>
        <mesh position={[0, -0.03, 0]}>
          <boxGeometry args={[0.1, 0.012, 0.245]} />
          <meshStandardMaterial color={palette.bone} roughness={0.6} />
        </mesh>
      </group>
      {motion &&
        ([[thighPod, THIGH_STRAP_R], [shankPod, SHANK_STRAP_R]] as const).map(([ref, rad], i) => (
          <group key={i} ref={ref} userData={{ radius: rad }}>
            <mesh>
              <torusGeometry args={[rad + 0.002, 0.009, 12, 48]} />
              <meshStandardMaterial color={palette.cloth} roughness={0.6} />
            </mesh>
            <group position={[0, rad + 0.012, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <RoundedBox args={[0.064, 0.05, 0.022]} radius={0.009} smoothness={3}>
                <meshStandardMaterial color={palette.cloth} roughness={0.35} metalness={0.3} />
              </RoundedBox>
              <mesh position={[0.018, 0.012, 0.012]}>
                <sphereGeometry args={[0.006, 12, 12]} />
                <meshBasicMaterial color={color} toneMapped={false} />
              </mesh>
            </group>
          </group>
        ))}
      <mesh ref={fan} geometry={fanGeo}>
        <meshBasicMaterial color={color} transparent opacity={0.22} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh ref={arc} geometry={arcGeo}>
        <meshBasicMaterial color={color} transparent opacity={0.85} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      {motion && (
        <line>
          <primitive object={trailGeo} attach="geometry" />
          <lineBasicMaterial color={color} transparent opacity={0.5} />
        </line>
      )}
      {motion && labels && (
        <group ref={labelAnchor}>
          <Html center distanceFactor={1.6} zIndexRange={[20, 0]}>
            <div ref={label} className={`kz-label kz-label-${side.toLowerCase()}`} />
          </Html>
        </group>
      )}
    </group>
  );
}

/** A slow pulse around the operated knee, so it is easy to find. */
function KneeHalo({ kneeRef, color }: { kneeRef: React.RefObject<THREE.Mesh | null>; color: string }) {
  const ring = useRef<THREE.Mesh>(null);
  useFrame(({ clock, camera }) => {
    if (!ring.current || !kneeRef.current) return;
    ring.current.position.copy(kneeRef.current.position);
    ring.current.quaternion.copy(camera.quaternion);
    const t = (clock.elapsedTime % 1.8) / 1.8;
    ring.current.scale.setScalar(1 + t * 0.9);
    (ring.current.material as THREE.MeshBasicMaterial).opacity = 0.45 * (1 - t);
  });
  return (
    <mesh ref={ring}>
      <ringGeometry args={[0.06, 0.068, 48]} />
      <meshBasicMaterial color={color} transparent opacity={0.4} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

function Pelvis({ poses, palette }: { poses: MutableRefObject<Record<Side, LegPose | null>>; palette: ScenePalette }) {
  const block = useRef<THREE.Group>(null);
  const X = useMemo(() => new THREE.Vector3(1, 0, 0), []);
  useFrame(() => {
    const l = poses.current.LEFT;
    const r = poses.current.RIGHT;
    if (!l || !r || !block.current) return;
    // Shorts: a rounded block across both hips that tilts when the hips sit at different heights.
    block.current.position.copy(l.hip).add(r.hip).multiplyScalar(0.5);
    block.current.quaternion.setFromUnitVectors(X, new THREE.Vector3().subVectors(l.hip, r.hip).normalize());
  });
  return (
    <group ref={block}>
      <RoundedBox args={[2 * HIP_X + 0.17, 0.17, 0.19]} radius={0.07} smoothness={5} position={[0, 0.03, -0.005]} castShadow>
        <meshStandardMaterial color={palette.cloth} roughness={0.75} />
      </RoundedBox>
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

export default function KneeScene({ legs, timeRef, operated, theme, view = "three-quarter", autoRotate = false, bloom = true, labels = true }: {
  labels?: boolean;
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
      <hemisphereLight args={[theme === "light" ? "#ffffff" : "#c9d6ff", theme === "light" ? "#dfe6f2" : "#141b2c", theme === "light" ? 0.9 : 0.55]} />
      <directionalLight position={[2.5, 4, 2]} intensity={theme === "light" ? 1.6 : 1.1} castShadow
        shadow-mapSize={[1024, 1024]} />
      <pointLight position={[1.5, 0.8, 1]} intensity={theme === "light" ? 1.5 : 3} color={palette.left} distance={5} />
      <pointLight position={[-1.5, 0.8, 1]} intensity={theme === "light" ? 1.5 : 3} color={palette.right} distance={5} />
      <Environment resolution={128}>
        <Lightformer form="rect" intensity={2.2} position={[0, 3, 2]} scale={[6, 2, 1]} />
        <Lightformer form="rect" intensity={1.2} color={palette.left} position={[3, 1, 0]} rotation-y={-Math.PI / 2} scale={[3, 2, 1]} />
        <Lightformer form="rect" intensity={1.2} color={palette.right} position={[-3, 1, 0]} rotation-y={Math.PI / 2} scale={[3, 2, 1]} />
      </Environment>
      <Leg side="LEFT" motion={legs.LEFT} timeRef={timeRef} palette={palette} operated={operated === "LEFT"} poses={poses} labels={labels} />
      <Leg side="RIGHT" motion={legs.RIGHT} timeRef={timeRef} palette={palette} operated={operated === "RIGHT"} poses={poses} labels={labels} />
      <Pelvis poses={poses} palette={palette} />
      <mesh position={[0, -0.012, 0]} receiveShadow>
        <cylinderGeometry args={[0.95, 0.98, 0.024, 96]} />
        <meshStandardMaterial color={palette.floor} roughness={0.85} />
      </mesh>
      <mesh position={[0, 0.0015, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.6, 0.604, 96]} />
        <meshBasicMaterial color={palette.grid} />
      </mesh>
      <mesh position={[0, 0.0015, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.93, 0.95, 96]} />
        <meshBasicMaterial color={palette.left} transparent opacity={0.35} />
      </mesh>
      <ContactShadows position={[0, 0.002, 0]} opacity={theme === "light" ? 0.38 : 0.6} scale={2.2} blur={2.2} far={1.4} />
      <CameraRig view={view} autoRotate={autoRotate} />
      {bloom && theme === "dark" && (
        <EffectComposer>
          <Bloom luminanceThreshold={0.55} intensity={0.85} mipmapBlur />
        </EffectComposer>
      )}
    </Canvas>
  );
}
