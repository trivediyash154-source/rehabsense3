import type { LegMotion, Recording } from "@/lib/api/replay";

/**
 * Exercise suggestions from a recorded test.
 *
 * The rules are deliberately simple and readable: they look at how far the
 * involved knee bent, whether it straightened fully, and how its range
 * compares with the other leg (the limb symmetry index, LSI). They point at
 * common lower-limb (knee) rehabilitation exercises; they do not prescribe.
 * Every screen that shows them says to follow the physiotherapist.
 */

export type Goal = "bend" | "straighten" | "strength" | "balance";

export type Exercise = {
  id: string;
  name: string;
  goal: Goal;
  /** Plain-language steps. */
  how: string[];
  dose: string;
  /** YouTube video id, played from youtube-nocookie.com inside the page. */
  video: string;
  /** Who made the video, as YouTube lists it. */
  source: string;
  /** Knee range the 3D model shows for this exercise, in degrees. */
  range: [number, number];
  /** "operated": only the operated leg moves; "both": both knees bend together. */
  legs: "operated" | "both";
  /** Seconds per repetition in the 3D model; a long hold is shown as a slow wave. */
  period: number;
  /** For the guided session: sets, and either reps per set or seconds held. */
  sets: number;
  reps?: number;
  hold?: number;
};

export const LIBRARY: Exercise[] = [
  {
    id: "quad-set", name: "Quad sets", goal: "straighten",
    how: ["Sit or lie with the leg straight.", "Tighten the thigh muscle and push the back of the knee down.", "Hold 5 seconds, then relax."],
    dose: "10 holds, 3 times a day", video: "0taDLymu4SU", source: "Physical therapist demonstration",
    range: [0, 6], legs: "operated", period: 5, sets: 1, reps: 10,
  },
  {
    id: "heel-prop", name: "Heel prop", goal: "straighten",
    how: ["Sit with the heel resting on a rolled towel, knee unsupported.", "Let gravity straighten the knee.", "Relax the thigh and stay still."],
    dose: "3 to 5 minutes, a few times a day", video: "apRqmmDCclI", source: "BSR Physical Therapy",
    range: [0, 8], legs: "operated", period: 8, sets: 1, hold: 180,
  },
  {
    id: "prone-hang", name: "Prone hang", goal: "straighten",
    how: ["Lie face down with the legs hanging off the end of the bed from the knee.", "Let the lower legs hang.", "Breathe and relax the thigh."],
    dose: "3 to 5 minutes", video: "522IEV_3U1A", source: "Physical therapist demonstration",
    range: [0, 10], legs: "operated", period: 8, sets: 1, hold: 180,
  },
  {
    id: "straight-leg-raise", name: "Straight leg raise", goal: "strength",
    how: ["Lie on your back, other knee bent.", "Tighten the thigh so the knee is fully straight.", "Lift the straight leg to the height of the other knee, lower slowly."],
    dose: "10 lifts, 3 sets", video: "ZiBZsFKDkUo", source: "MOON Knee Group",
    range: [0, 5], legs: "operated", period: 3, sets: 3, reps: 10,
  },
  {
    id: "heel-slide", name: "Heel slides", goal: "bend",
    how: ["Lie on your back, legs straight.", "Slide the heel towards you, bending the knee as far as is comfortable.", "Slide back until straight."],
    dose: "15 slides, 2 to 3 sets", video: "8nySM2zJxpM", source: "Knee rehabilitation demonstration",
    range: [0, 95], legs: "operated", period: 4, sets: 3, reps: 15,
  },
  {
    id: "seated-heel-slide", name: "Seated heel slide", goal: "bend",
    how: ["Sit on a chair, foot flat on the floor.", "Slide the foot back under the chair to bend the knee.", "Hold a few seconds, slide forward again."],
    dose: "15 slides, 2 sets", video: "la66yOtIGuc", source: "Knee rehabilitation demonstration",
    range: [10, 100], legs: "operated", period: 4, sets: 2, reps: 15,
  },
  {
    id: "wall-slide", name: "Wall slides", goal: "bend",
    how: ["Lie on your back with the feet up on a wall.", "Let the foot slide down the wall, bending the knee.", "Push back up slowly."],
    dose: "10 to 15 slides", video: "b00UCkvYgzE", source: "Virginia Sportsmedicine Institute",
    range: [0, 100], legs: "operated", period: 4, sets: 2, reps: 12,
  },
  {
    id: "terminal-knee-extension", name: "Terminal knee extension", goal: "straighten",
    how: ["Loop a band behind the knee, anchored in front of you.", "Start with the knee slightly bent.", "Straighten the knee fully against the band, then ease off."],
    dose: "15 reps, 3 sets", video: "cU1rJjacMFE", source: "Knee rehabilitation demonstration",
    range: [0, 30], legs: "operated", period: 3, sets: 3, reps: 15,
  },
  {
    id: "mini-squat", name: "Mini squats (to 45°)", goal: "strength",
    how: ["Stand with feet hip-width apart, hands on a counter if needed.", "Bend both knees a little, weight even on both legs.", "Stop well before the knees reach 45°, then stand up."],
    dose: "10 to 15 reps, 3 sets", video: "B4V33-8OH_8", source: "Physiotherapy exercise video",
    range: [0, 45], legs: "both", period: 3.5, sets: 3, reps: 12,
  },
  {
    id: "wall-squat", name: "Wall squat", goal: "strength",
    how: ["Lean your back on a wall, feet a step forward.", "Slide down into a shallow squat.", "Hold, then slide up."],
    dose: "Hold 10 to 20 seconds, 5 times", video: "hvl44EqSuTw", source: "Physio Logic",
    range: [0, 60], legs: "both", period: 6, sets: 5, hold: 15,
  },
  {
    id: "step-up", name: "Step ups", goal: "strength",
    how: ["Stand facing a low step (about 15 cm).", "Step up with the involved leg and straighten it fully.", "Step down slowly with the other leg."],
    dose: "10 reps, 3 sets", video: "2g6G_GpsBoc", source: "Physio Logic",
    range: [0, 60], legs: "operated", period: 3, sets: 3, reps: 10,
  },
  {
    id: "glute-bridge", name: "Glute bridge", goal: "strength",
    how: ["Lie on your back, knees bent, feet flat.", "Squeeze the buttocks and lift the hips.", "Lower slowly."],
    dose: "12 reps, 3 sets", video: "Xgtkb8e6_vk", source: "Knee rehabilitation demonstration",
    range: [70, 90], legs: "both", period: 3, sets: 3, reps: 12,
  },
  {
    id: "single-leg-balance", name: "Single-leg balance", goal: "balance",
    how: ["Stand on the involved leg, knee soft, near a support.", "Keep the hips level.", "Make it harder on a cushion once it feels easy."],
    dose: "30 seconds, 3 to 5 times", video: "rL5rtGaZ5eU", source: "Balance training demonstration",
    range: [5, 15], legs: "operated", period: 2.5, sets: 3, hold: 30,
  },
  {
    id: "single-leg-bridge", name: "Single-leg bridge", goal: "balance",
    how: ["Lie on your back, involved knee bent, other leg straight up.", "Push through the heel and lift the hips.", "Keep the hips level and lower slowly."],
    dose: "8 to 10 reps, 3 sets", video: "vHhMo4C0z3s", source: "Knee rehabilitation demonstration",
    range: [70, 90], legs: "operated", period: 3, sets: 3, reps: 8,
  },
];

export type Avoid = { name: string; why: string };

const AVOID: Record<string, Avoid> = {
  deepSquat: { name: "Deep squats and full kneeling", why: "They force the knee past the bend it reached in the test." },
  lunge: { name: "Lunges", why: "A lot of load on one knee before the range and strength are back." },
  jump: { name: "Jumping, hopping and running", why: "Landing multiplies the load on the knee; it waits until strength and control are tested." },
  pivot: { name: "Pivoting sports (football, badminton, kabaddi)", why: "Twisting on a planted foot puts high rotational stress through the knee." },
  legExtension: { name: "Heavy seated leg-extension machine", why: "Heavy open-chain loading near a straight knee can stress healing knee structures early on." },
  forceBend: { name: "Forcing the bend through sharp pain", why: "Pushing hard into pain raises swelling, which then limits the range." },
  returnSport: { name: "Going back to sport without a hop test", why: "Return to sport is decided by strength and hop tests, not by range alone." },
};

export type Metrics = {
  operated: "LEFT" | "RIGHT";
  /** Whether the operated leg was set on the patient record or guessed. */
  operatedKnown: boolean;
  opPeak: number | null;
  otherPeak: number | null;
  opRange: number | null;
  otherRange: number | null;
  /** Operated range as a percentage of the other leg's. */
  lsi: number | null;
  /** How far short of straight the operated knee stayed (degrees); null without a trace. */
  extensionLag: number | null;
};

export type Plan = {
  stage: { key: string; title: string; summary: string };
  doList: { exercise: Exercise; why: string }[];
  avoid: Avoid[];
  metrics: Metrics;
};

/** The numbers the rules use, read from a recording (and its trace when loaded). */
export function metricsFrom(rec: Recording, motions?: Partial<Record<"LEFT" | "RIGHT", LegMotion>>): Metrics {
  const L = rec.legs.find((g) => g.leg === "LEFT");
  const R = rec.legs.find((g) => g.leg === "RIGHT");
  let operated = rec.operated_leg;
  const operatedKnown = operated != null;
  if (!operated) {
    // Unknown: treat the leg that bent less as the one to work on.
    operated = (L?.peak_flexion_deg ?? Infinity) <= (R?.peak_flexion_deg ?? Infinity) ? "LEFT" : "RIGHT";
  }
  const op = operated === "LEFT" ? L : R;
  const other = operated === "LEFT" ? R : L;
  const range = (g?: typeof L) => g?.rom_deg_mean ?? g?.peak_flexion_deg ?? null;
  const opRange = range(op);
  const otherRange = range(other);
  const lsi = opRange != null && otherRange ? Math.round((opRange / otherRange) * 100) : null;
  let extensionLag: number | null = null;
  const m = motions?.[operated];
  if (m && m.knee.length > 10) {
    const sorted = Array.from(m.knee).sort((a, b) => a - b);
    extensionLag = Math.max(0, Math.round(sorted[Math.floor(sorted.length * 0.05)]));
  }
  return {
    operated, operatedKnown,
    opPeak: op?.peak_flexion_deg ?? null,
    otherPeak: other?.peak_flexion_deg ?? null,
    opRange, otherRange, lsi, extensionLag,
  };
}

const byId = (id: string) => LIBRARY.find((e) => e.id === id)!;

export function planFrom(m: Metrics): Plan {
  const side = m.operated === "LEFT" ? "Left" : "Right";
  const peak = m.opPeak != null ? Math.round(m.opPeak) : null;
  const lsi = m.lsi;
  const items: { id: string; why: string }[] = [];
  const avoid: Avoid[] = [];
  let stage: Plan["stage"];

  const lag = m.extensionLag != null && m.extensionLag > 5;
  if (lag) {
    items.push(
      { id: "quad-set", why: `The ${side.toLowerCase()} knee stayed about ${m.extensionLag}° short of straight. Quad sets teach the thigh to lock it straight.` },
      { id: "heel-prop", why: "Long, relaxed time in a straight position is how the last few degrees come back." },
    );
  }

  if (peak == null || peak < 90) {
    stage = {
      key: "bend",
      title: "Mobility: recover the bend",
      summary: peak == null
        ? "This test has no bend reading for the involved knee, so the plan starts with gentle range work."
        : `${side} knee bent to ${peak}°. A common early aim is a comfortable bend past 90° before loading it.`,
    };
    items.push(
      { id: "heel-slide", why: `Bends the knee a little further each slide, without body weight on it.` },
      { id: "wall-slide", why: "Gravity helps the bend, so the thigh can stay relaxed." },
      { id: "seated-heel-slide", why: "An easy way to add bend through the day, sitting at a desk." },
      { id: "straight-leg-raise", why: "Keeps the thigh muscle working while the range comes back." },
    );
    avoid.push(AVOID.deepSquat, AVOID.lunge, AVOID.jump, AVOID.legExtension, AVOID.forceBend);
  } else if (lsi != null && lsi < 80) {
    stage = {
      key: "strength",
      title: "Symmetry: even out the two limbs",
      summary: `${side} knee reached ${peak}°, but moved through ${lsi}% of the other leg's range. The aim now is getting both legs to work equally.`,
    };
    items.push(
      { id: "mini-squat", why: "Both legs share the load; watch that weight does not shift to the stronger side." },
      { id: "step-up", why: `Makes the ${side.toLowerCase()} leg do the work alone, in a safe range.` },
      { id: "terminal-knee-extension", why: "Strengthens the last part of straightening, where weak knees give way." },
      { id: "glute-bridge", why: "Strong hips keep the knee from caving in." },
    );
    avoid.push(AVOID.jump, AVOID.pivot, AVOID.legExtension, AVOID.lunge);
  } else if (lsi == null || lsi < 90 || peak < 120) {
    stage = {
      key: "control",
      title: "Strength and control",
      summary: `${side} knee reached ${peak}°${lsi != null ? ` with ${lsi}% of the other leg's range` : ""}. Next comes control on one leg.`,
    };
    items.push(
      { id: "step-up", why: "Single-leg strength through the range you already have." },
      { id: "single-leg-balance", why: "Trains the small muscles that keep the knee steady." },
      { id: "wall-squat", why: "Builds thigh strength in a controlled, supported position." },
      { id: "single-leg-bridge", why: "Hip and hamstring strength on the operated side alone." },
    );
    avoid.push(AVOID.jump, AVOID.pivot, AVOID.returnSport);
  } else {
    stage = {
      key: "advanced",
      title: "Near-symmetric",
      summary: `${side} knee reached ${peak}° and ${lsi}% of the other leg's range. Progressing further is the clinician's decision, based on strength and functional tests.`,
    };
    items.push(
      { id: "single-leg-balance", why: "Keep the balance work going; make it harder on a cushion." },
      { id: "single-leg-bridge", why: "Keeps the hamstrings and hips strong, which supports the knee." },
      { id: "step-up", why: "Use a higher step and slow the way down." },
    );
    avoid.push(AVOID.returnSport, AVOID.pivot);
  }

  const seen = new Set<string>();
  const doList = items
    .filter((i) => (seen.has(i.id) ? false : (seen.add(i.id), true)))
    .map((i) => ({ exercise: byId(i.id), why: i.why }));
  return { stage, doList, avoid, metrics: m };
}

/** A smooth, looping motion for the 3D model: the knee moving through the exercise's range. */
export function demoMotion(ex: Exercise, operated: "LEFT" | "RIGHT"): Partial<Record<"LEFT" | "RIGHT", LegMotion>> {
  const n = 120;
  const duration = ex.period * 2;
  const make = (leg: "LEFT" | "RIGHT", moving: boolean): LegMotion => {
    const t = new Float32Array(n);
    const knee = new Float32Array(n);
    const thigh = new Float32Array(n);
    const shank = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const tt = (i / (n - 1)) * duration;
      const phase = (1 - Math.cos((2 * Math.PI * tt) / ex.period)) / 2;
      const k = moving ? ex.range[0] + (ex.range[1] - ex.range[0]) * phase : 0;
      t[i] = tt;
      knee[i] = k;
      thigh[i] = k * 0.55;
      shank[i] = k * 0.45;
    }
    return { leg, sessionId: 0, t, knee, thigh, shank, force: null, shankAcc: null, shankGyro: null, thighAcc: null, thighGyro: null, duration, reps: [] };
  };
  return {
    LEFT: make("LEFT", ex.legs === "both" || operated === "LEFT"),
    RIGHT: make("RIGHT", ex.legs === "both" || operated === "RIGHT"),
  };
}

export const GOAL_LABEL: Record<Goal, string> = {
  bend: "Bend",
  straighten: "Straighten",
  strength: "Strength",
  balance: "Balance",
};
