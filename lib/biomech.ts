import { sampleLeg, type LegMotion } from "@/lib/api/replay";
import type { SessionAnalysis } from "@/lib/api/movement";

/**
 * Small, documented biomechanics helpers. Everything here is derived from the
 * recorded signals with a stated formula, so each number on screen can say
 * how it was computed.
 */

export type Pair = { t: Float32Array; L: Float32Array; R: Float32Array; dt: number };

/** Both knee angles on one time grid (each stream aligned at its first sample). */
export function bilateral(left: LegMotion, right: LegMotion, dt = 0.1): Pair {
  const T = Math.min(left.duration, right.duration);
  const n = Math.max(2, Math.floor(T / dt) + 1);
  const t = new Float32Array(n);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const ti = i * dt;
    t[i] = ti;
    L[i] = sampleLeg(left, ti).knee;
    R[i] = sampleLeg(right, ti).knee;
  }
  return { t, L, R, dt };
}

/** Thigh tilt against shank tilt for one limb (intra-limb coordination), on a time grid. */
export function intraLimb(m: LegMotion, dt = 0.1): Pair {
  const n = Math.max(2, Math.floor(m.duration / dt) + 1);
  const t = new Float32Array(n);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s = sampleLeg(m, i * dt);
    t[i] = i * dt;
    L[i] = s.thigh;
    R[i] = s.shank;
  }
  return { t, L, R, dt };
}

const mean = (a: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i];
  return a.length ? s / a.length : 0;
};

function pearson(a: ArrayLike<number>, b: ArrayLike<number>, shift = 0): number {
  const n = a.length - Math.abs(shift);
  if (n < 5) return 0;
  let sa = 0, sb = 0;
  for (let i = 0; i < n; i++) { sa += a[i + Math.max(0, -shift)]; sb += b[i + Math.max(0, shift)]; }
  const ma = sa / n, mb = sb / n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i + Math.max(0, -shift)] - ma;
    const y = b[i + Math.max(0, shift)] - mb;
    num += x * y; da += x * x; db += y * y;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

export type CyclogramStats = {
  /** Mean perpendicular distance from the symmetry line L = R, in degrees. */
  deviation: number;
  /** Pearson correlation of the two knee angles at zero lag. */
  r: number;
  /** Lag (s) that best aligns right to left; positive = right follows left. */
  lag: number;
  /** Correlation at that lag. */
  rLag: number;
  /** Share of samples where the left knee is bent more than the right (0..1). */
  leftDominant: number;
};

/** Bilateral cyclogram descriptors (angle–angle diagram of left vs right knee). */
export function cyclogramStats(p: Pair): CyclogramStats {
  let dev = 0, leftMore = 0;
  for (let i = 0; i < p.L.length; i++) {
    dev += Math.abs(p.L[i] - p.R[i]) / Math.SQRT2;
    if (p.L[i] > p.R[i]) leftMore++;
  }
  const maxShift = Math.round(1.5 / p.dt);
  let best = 0, bestR = -2;
  for (let s = -maxShift; s <= maxShift; s++) {
    const r = pearson(p.L, p.R, s);
    if (r > bestR) { bestR = r; best = s; }
  }
  return {
    deviation: dev / p.L.length,
    r: pearson(p.L, p.R, 0),
    lag: best * p.dt,
    rLag: bestR,
    leftDominant: leftMore / p.L.length,
  };
}

export type Rep = SessionAnalysis["repetitions"][number];

export type RepStats = {
  n: number;
  romMean: number | null;
  romCv: number | null;
  /** Change in range from the first third of reps to the last third, as % of the first third. */
  romDrift: number | null;
  velMean: number | null;
  sparcMedian: number | null;
  forceMean: number | null;
};

const median = (a: number[]) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function repStats(reps: Rep[]): RepStats {
  const rom = reps.map((r) => r.rom_proxy_deg).filter((v) => Number.isFinite(v));
  const vel = reps.map((r) => r.peak_velocity_dps).filter((v): v is number => v != null);
  const sparc = reps.map((r) => r.smoothness_sparc).filter((v): v is number => v != null);
  const force = reps.map((r) => r.force_peak).filter((v): v is number => v != null);
  const m = rom.length ? mean(rom) : null;
  let cv: number | null = null;
  if (m && rom.length > 2) {
    const sd = Math.sqrt(rom.reduce((s, v) => s + (v - m) ** 2, 0) / (rom.length - 1));
    cv = (sd / m) * 100;
  }
  let drift: number | null = null;
  if (rom.length >= 6) {
    const k = Math.floor(rom.length / 3);
    const a = mean(rom.slice(0, k));
    const b = mean(rom.slice(-k));
    drift = a ? ((b - a) / a) * 100 : null;
  }
  return {
    n: reps.length,
    romMean: m,
    romCv: cv,
    romDrift: drift,
    velMean: vel.length ? mean(vel) : null,
    sparcMedian: median(sparc),
    forceMean: force.length ? mean(force) : null,
  };
}

/** Asymmetry the way force-plate reports show it: (L − R) ÷ max(L, R) × 100, positive = left larger. */
export function asymmetryPct(l: number | null, r: number | null): number | null {
  if (l == null || r == null) return null;
  const m = Math.max(Math.abs(l), Math.abs(r));
  return m > 0 ? ((l - r) / m) * 100 : 0;
}

/** A knee-angle repetition, time-normalised to 0..100 % (101 points), averaged over reps. */
export function meanCycle(motion: LegMotion, maxReps = 30): Float32Array | null {
  const reps = motion.reps;
  if (reps.length < 2) return null;
  const out = new Float32Array(101);
  let used = 0;
  for (let i = 0; i < Math.min(reps.length, maxReps); i++) {
    // A repetition spans halfway to the neighbouring bends on each side.
    const prev = i > 0 ? reps[i - 1].t : reps[i].t - (reps[i + 1].t - reps[i].t);
    const next = i < reps.length - 1 ? reps[i + 1].t : reps[i].t + (reps[i].t - reps[i - 1].t);
    const a = (prev + reps[i].t) / 2;
    const b = (reps[i].t + next) / 2;
    if (a < 0 || b > motion.duration || b - a < 0.6) continue;
    for (let k = 0; k <= 100; k++) out[k] += sampleLeg(motion, a + ((b - a) * k) / 100).knee;
    used++;
  }
  if (!used) return null;
  for (let k = 0; k <= 100; k++) out[k] /= used;
  return out;
}
