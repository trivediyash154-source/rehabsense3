import { apiFetch } from "./client";
import type { SessionTrace } from "./movement";

/** One leg of a recording that can be replayed in 3D. */
export type RecordingLeg = {
  leg: "LEFT" | "RIGHT";
  session_id: number;
  trace_rows: number;
  duration_s: number | null;
  repetitions: number | null;
  rom_deg_mean: number | null;
  peak_flexion_deg: number | null;
  knee_available: boolean;
};

/** An ended recording with a stored knee-angle trace (GET /sessions/recordings). */
export type Recording = {
  id: number;
  kind: "PAIR" | "SINGLE";
  started_at: string | null;
  exercise_type: string;
  mode: string | null;
  patient_id: number;
  patient_name: string | null;
  operated_leg: "LEFT" | "RIGHT" | null;
  legs: RecordingLeg[];
};

export const replayApi = {
  recordings: (patientId?: number | null) =>
    apiFetch<{ items: Recording[] }>(`/sessions/recordings${patientId ? `?patient_id=${patientId}` : ""}`),
  trace: (sessionId: number) => apiFetch<SessionTrace>(`/sessions/${sessionId}/trace`),
};

/**
 * A leg's motion, read from its stored trace. In the one-leg KNEE layout the
 * LEFT IMU slot is the shank (0x68) and the RIGHT slot is the thigh (0x69);
 * each tilt is signed so that bending the knee is positive, and the knee angle
 * is their sum (backend/app/sensing/processor.py).
 */
export type LegMotion = {
  leg: "LEFT" | "RIGHT";
  sessionId: number;
  t: Float32Array;
  knee: Float32Array;
  thigh: Float32Array;
  shank: Float32Array;
  force: Float32Array | null;
  /** Measured IMU magnitudes per segment: |a| in g and |ω| in deg/s (null when not in the trace). */
  shankAcc: Float32Array | null;
  shankGyro: Float32Array | null;
  thighAcc: Float32Array | null;
  thighGyro: Float32Array | null;
  duration: number;
  /** Times of detected bends (local knee maxima), for the timeline marks. */
  reps: { t: number; peak: number }[];
};

export type LegSample = { knee: number; thigh: number; shank: number; force: number | null };

export function legMotionFromTrace(trace: SessionTrace, leg: "LEFT" | "RIGHT"): LegMotion | null {
  const col = (name: string) => trace.columns.indexOf(name);
  const it = col("t");
  const ik = col("knee_deg");
  const ish = col("left_tilt_deg");
  const ith = col("right_tilt_deg");
  const ifo = trace.columns.findIndex((c) => c.startsWith("force_"));
  const isa = col("left_acc_g");
  const isg = col("left_gyro_dps");
  const ita = col("right_acc_g");
  const itg = col("right_gyro_dps");

  if (it < 0 || ik < 0) return null;
  const rows = trace.rows.filter((r) => r[it] != null && r[ik] != null);
  if (rows.length < 5) return null;
  const t0 = rows[0][it] as number;
  const n = rows.length;
  const t = new Float32Array(n);
  const knee = new Float32Array(n);
  const thigh = new Float32Array(n);
  const shank = new Float32Array(n);
  const force = ifo >= 0 ? new Float32Array(n) : null;
  const arr = (i: number) => (i >= 0 ? new Float32Array(n) : null);
  const shankAcc = arr(isa);
  const shankGyro = arr(isg);
  const thighAcc = arr(ita);
  const thighGyro = arr(itg);
  rows.forEach((r, i) => {
    t[i] = (r[it] as number) - t0;
    knee[i] = r[ik] as number;
    const th = ith >= 0 ? r[ith] : null;
    const sh = ish >= 0 ? r[ish] : null;
    // Without both segment tilts, split the knee angle like a squat does.
    thigh[i] = th ?? knee[i] * 0.45;
    shank[i] = sh ?? knee[i] - thigh[i];
    if (force) force[i] = (r[ifo] as number | null) ?? 0;
    if (shankAcc) shankAcc[i] = (r[isa] as number | null) ?? 0;
    if (shankGyro) shankGyro[i] = (r[isg] as number | null) ?? 0;
    if (thighAcc) thighAcc[i] = (r[ita] as number | null) ?? 0;
    if (thighGyro) thighGyro[i] = (r[itg] as number | null) ?? 0;
  });
  return {
    leg, sessionId: trace.session_id, t, knee, thigh, shank, force, shankAcc, shankGyro, thighAcc, thighGyro,
    duration: t[n - 1], reps: findBends(t, knee),
  };
}

/** Local maxima of the knee angle that stand out from the recording's range. */
function findBends(t: Float32Array, knee: Float32Array): { t: number; peak: number }[] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of knee) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (!Number.isFinite(lo) || hi - lo < 8) return [];
  const threshold = lo + (hi - lo) * 0.45;
  const out: { t: number; peak: number }[] = [];
  for (let i = 1; i < knee.length - 1; i++) {
    if (knee[i] < threshold || knee[i] < knee[i - 1] || knee[i] < knee[i + 1]) continue;
    const last = out[out.length - 1];
    if (last && t[i] - last.t < 1.2) {
      if (knee[i] > last.peak) out[out.length - 1] = { t: t[i], peak: knee[i] };
      continue;
    }
    out.push({ t: t[i], peak: knee[i] });
  }
  return out;
}

/** Linear interpolation of a leg's angles at time `time` (seconds). */
export function sampleLeg(m: LegMotion, time: number): LegSample {
  const { t } = m;
  const n = t.length;
  if (time <= t[0]) return at(m, 0);
  if (time >= t[n - 1]) return at(m, n - 1);
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (t[mid] <= time) lo = mid;
    else hi = mid;
  }
  const f = (time - t[lo]) / Math.max(1e-6, t[hi] - t[lo]);
  const a = at(m, lo);
  const b = at(m, hi);
  return {
    knee: a.knee + (b.knee - a.knee) * f,
    thigh: a.thigh + (b.thigh - a.thigh) * f,
    shank: a.shank + (b.shank - a.shank) * f,
    force: a.force == null || b.force == null ? null : a.force + (b.force - a.force) * f,
  };
}

function at(m: LegMotion, i: number): LegSample {
  return { knee: m.knee[i], thigh: m.thigh[i], shank: m.shank[i], force: m.force ? m.force[i] : null };
}

/** Highest knee angle up to `time`, and bends completed so far. */
export function progressAt(m: LegMotion, time: number): { peak: number; bends: number } {
  let peak = -Infinity;
  for (let i = 0; i < m.t.length && m.t[i] <= time; i++) if (m.knee[i] > peak) peak = m.knee[i];
  return { peak: Number.isFinite(peak) ? peak : 0, bends: m.reps.filter((r) => r.t <= time).length };
}

/** Recorded tests for the selected patient (all visible tests when none is selected or it has none). */
export function pickPatientRecordings(items: Recording[], patientId: number | null | undefined): Recording[] {
  if (!patientId) return items;
  const own = items.filter((r) => r.patient_id === patientId);
  return own.length ? own : items;
}
