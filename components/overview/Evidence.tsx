"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { tooltipStyle, useChartColors } from "@/components/movement/Charts";
import { Prov, type ProvKind } from "@/components/ui/Prov";
import { movementApi, type SessionAnalysis } from "@/lib/api/movement";
import type { LegMotion, Recording } from "@/lib/api/replay";
import { asymmetryPct, bilateral, cyclogramStats, repStats, type RepStats } from "@/lib/biomech";
import { metricsFrom } from "@/lib/exercisePlan";

type Side = "LEFT" | "RIGHT";
type Analyses = Partial<Record<Side, SessionAnalysis>>;

/** The stored analysis (repetitions, model outputs, quality index) for each limb of a test. */
export function useAnalyses(rec: Recording | null) {
  const [data, setData] = useState<Analyses>({});
  useEffect(() => {
    if (!rec) return;
    let alive = true;
    setData({});
    Promise.all(rec.legs.map((g) => movementApi.analysis(g.session_id).then((a) => [g.leg, a] as const).catch(() => null)))
      .then((rows) => {
        if (!alive) return;
        const out: Analyses = {};
        rows.forEach((r) => { if (r) out[r[0]] = r[1]; });
        setData(out);
      });
    return () => { alive = false; };
  }, [rec]);
  return data;
}

const kneeReps = (a?: SessionAnalysis) => (a ? a.repetitions.filter((r) => r.kind?.toLowerCase().includes("rep")) : []);

type Evidence = { label: string; value: string; prov: ProvKind };
type Insight = {
  id: string;
  title: string;
  detail: string;
  evidence: Evidence[];
  method: string;
  kind: "rule" | "ml";
  confidence?: number | null;
  attention?: boolean;
};

const f1 = (v: number | null | undefined, unit = "") => (v == null || !Number.isFinite(v) ? "–" : `${v.toFixed(1)}${unit}`);

function buildInsights(rec: Recording, legs: Partial<Record<Side, LegMotion>>, an: Analyses): Insight[] {
  const out: Insight[] = [];
  const m = metricsFrom(rec);
  const inv = m.operated === "LEFT" ? "left" : "right";
  const other = m.operated === "LEFT" ? "right" : "left";
  const rs: Partial<Record<Side, RepStats>> = { LEFT: repStats(kneeReps(an.LEFT)), RIGHT: repStats(kneeReps(an.RIGHT)) };

  if (m.lsi != null) {
    out.push({
      id: "lsi",
      title: m.lsi >= 90 ? `Ranges are close: ${m.lsi}% limb symmetry` : `The ${inv} knee moved through ${m.lsi}% of the ${other} knee's range`,
      detail: m.lsi >= 90
        ? "Both knees bent through a similar range in this test."
        : `Below the 90% reference that rehabilitation studies commonly use for limb symmetry.`,
      evidence: [
        { label: `${inv} knee, mean range per repetition`, value: f1(m.opRange, "°"), prov: "derived" },
        { label: `${other} knee, mean range per repetition`, value: f1(m.otherRange, "°"), prov: "derived" },
        { label: "Limb symmetry index", value: `${m.lsi}%`, prov: "derived" },
      ],
      method: "LSI = involved-limb range ÷ other-limb range × 100, using each limb's mean knee range per detected repetition. The involved limb comes from the patient record (or, if unset, the limb that bent less).",
      kind: "rule",
      attention: m.lsi < 90,
    });
  }

  if (legs.LEFT && legs.RIGHT) {
    const s = cyclogramStats(bilateral(legs.LEFT, legs.RIGHT));
    const lead = s.lag >= 0 ? "right knee followed the left" : "left knee followed the right";
    out.push({
      id: "coord",
      title: Math.abs(s.lag) >= 0.2 ? `The ${lead} by about ${Math.abs(s.lag).toFixed(1)} s` : "The two knees moved together in time",
      detail: `Correlation between the knees was r = ${s.r.toFixed(2)} (r = ${s.rLag.toFixed(2)} after shifting by the best-fit lag). The trajectory stayed on average ${s.deviation.toFixed(1)}° from the symmetry line.`,
      evidence: [
        { label: "Pearson r, zero lag", value: s.r.toFixed(2), prov: "derived" },
        { label: "Best-fit lag", value: `${s.lag >= 0 ? "+" : ""}${s.lag.toFixed(1)} s`, prov: "derived" },
        { label: "Mean distance from L = R", value: f1(s.deviation, "°"), prov: "derived" },
        { label: "Time with the left bent more", value: `${Math.round(s.leftDominant * 100)}%`, prov: "derived" },
      ],
      method: "Cross-correlation of the two knee-angle streams over ±1.5 s on a 0.1 s grid. Streams from the two boards are aligned at their first sample, so a start offset between boards shows up as lag: read it as indicative.",
      kind: "rule",
      attention: Math.abs(s.lag) >= 0.3 || s.deviation > 10,
    });
  }

  for (const side of ["LEFT", "RIGHT"] as Side[]) {
    const st = rs[side];
    if (!st || st.n < 6 || st.romDrift == null) continue;
    if (Math.abs(st.romDrift) < 10) continue;
    const word = side === "LEFT" ? "left" : "right";
    out.push({
      id: `drift-${side}`,
      title: `${word === "left" ? "Left" : "Right"} knee range ${st.romDrift < 0 ? "fell" : "rose"} ${Math.abs(st.romDrift).toFixed(0)}% across the set`,
      detail: st.romDrift < 0
        ? "The last third of repetitions bent less than the first third. Fatigue or discomfort are possible reasons; the data cannot tell which."
        : "Later repetitions bent further than early ones, as often happens once the movement warms up.",
      evidence: [
        { label: "Repetitions detected", value: String(st.n), prov: "derived" },
        { label: "Mean range", value: f1(st.romMean, "°"), prov: "derived" },
        { label: "Variation between reps (CV)", value: f1(st.romCv, "%"), prov: "derived" },
        { label: "First third → last third", value: `${st.romDrift > 0 ? "+" : ""}${st.romDrift.toFixed(0)}%`, prov: "derived" },
      ],
      method: "Mean range of the last third of repetitions against the first third. Repetitions come from the server's peak detector (rep-peak-v1).",
      kind: "rule",
      attention: st.romDrift < 0,
    });
  }

  const sl = rs.LEFT?.sparcMedian;
  const sr = rs.RIGHT?.sparcMedian;
  if (sl != null && sr != null && Math.abs(sl - sr) > 0.3) {
    const rough = sl < sr ? "left" : "right";
    out.push({
      id: "sparc",
      title: `The ${rough} knee moved less smoothly`,
      detail: "Smoothness uses the spectral arc length (SPARC): values further below zero mean a jerkier, less controlled movement.",
      evidence: [
        { label: "SPARC, left (median)", value: sl.toFixed(2), prov: "derived" },
        { label: "SPARC, right (median)", value: sr.toFixed(2), prov: "derived" },
      ],
      method: "SPARC computed per repetition from the angular-velocity profile, then the median per limb.",
      kind: "rule",
      attention: true,
    });
  }

  const fl = rs.LEFT?.forceMean ?? null;
  const fr = rs.RIGHT?.forceMean ?? null;
  const fa = asymmetryPct(fl, fr);
  if (fa != null && Math.abs(fa) >= 10) {
    out.push({
      id: "load",
      title: `The ${fa > 0 ? "right" : "left"} heel took ${Math.abs(fa).toFixed(0)}% less peak load per repetition`,
      detail: "Heel pressure comes from the force-sensitive resistor under each heel. It is uncalibrated, so compare the two sides, not absolute values.",
      evidence: [
        { label: "Left heel, mean peak (ADC, 0–1)", value: fl!.toFixed(3), prov: "measured" },
        { label: "Right heel, mean peak (ADC, 0–1)", value: fr!.toFixed(3), prov: "measured" },
        { label: "Asymmetry (L − R) ÷ max", value: `${fa > 0 ? "+" : ""}${fa.toFixed(0)}%`, prov: "derived" },
      ],
      method: "Peak heel signal within each detected repetition, averaged per side. Raw ADC normalised 0–1; not converted to newtons.",
      kind: "rule",
      attention: true,
    });
  }

  for (const side of ["LEFT", "RIGHT"] as Side[]) {
    const a = an[side];
    const act = a?.summary?.activity as { model?: string; seconds_by_activity?: Record<string, number>; classified_seconds?: number; low_confidence_windows?: number; windows?: number } | undefined;
    if (!act?.seconds_by_activity || !act.classified_seconds) continue;
    const [top, secs] = Object.entries(act.seconds_by_activity).sort((x, y) => y[1] - x[1])[0] ?? [];
    if (!top) continue;
    const conf = a!.activity_segments.length
      ? a!.activity_segments.reduce((s, g) => s + (g.mean_confidence ?? 0) * g.windows, 0) / Math.max(1, a!.activity_segments.reduce((s, g) => s + g.windows, 0))
      : null;
    const labelled = a!.exercise_type.toLowerCase().replace(/_/g, " ");
    const agrees = labelled.includes(top) || top.includes(labelled);
    out.push({
      id: `act-${side}`,
      title: `Activity model (${side.toLowerCase()} board): mostly "${top}"${agrees ? "" : `, but the test was recorded as ${labelled}`}`,
      detail: agrees
        ? "The classifier agrees with the exercise chosen for this test."
        : "The classifier disagrees with the recorded exercise. With few training examples from this hardware, treat the model's label as unreliable here.",
      evidence: [
        { label: `Seconds classified as ${top}`, value: `${Math.round(secs)} of ${Math.round(act.classified_seconds)} s`, prov: "ml" },
        { label: "Mean model confidence", value: conf != null ? `${Math.round(conf * 100)}%` : "–", prov: "ml" },
        { label: "Low-confidence windows", value: `${act.low_confidence_windows ?? 0} of ${act.windows ?? "–"}`, prov: "ml" },
      ],
      method: `${act.model ?? "Activity model"}: classifies 2 s windows of the IMU features. Hardware and clinical validation: ${a!.validation?.rehabsense_hardware ?? "not validated"}, ${a!.validation?.clinical ?? "not validated"}.`,
      kind: "ml",
      confidence: conf,
      attention: !agrees,
    });
  }
  return out;
}

export function Insights({ rec, legs, analyses }: { rec: Recording; legs: Partial<Record<Side, LegMotion>>; analyses: Analyses }) {
  const items = useMemo(() => buildInsights(rec, legs, analyses), [rec, legs, analyses]);
  const [open, setOpen] = useState<string | null>(null);
  const first = items[0]?.id ?? null;
  const current = open ?? first;
  return (
    <section className="ins" aria-label="Insights with their evidence">
      <header>
        <h3>Findings, with their evidence</h3>
        <p>Each finding states the numbers behind it, how they were computed, and whether a rule or a model produced it.</p>
      </header>
      {items.length === 0 ? (
        <p className="ins-empty">Not enough data in this test for findings. Record both limbs with a few repetitions each.</p>
      ) : (
        <ol>
          {items.map((it) => {
            const on = current === it.id;
            return (
              <li key={it.id} className={`${on ? "is-open" : ""} ${it.attention ? "is-attn" : ""}`}>
                <button type="button" onClick={() => setOpen(on ? "" : it.id)} aria-expanded={on}>
                  <span className="ins-kind">{it.kind === "ml" ? <Prov k="ml" label="Model" /> : <Prov k="derived" label="Rule" />}</span>
                  <span className="ins-title">{it.title}</span>
                  {it.kind === "ml" && it.confidence != null && (
                    <span className="ins-conf" title="Mean model confidence"><i style={{ width: `${Math.round(it.confidence * 100)}%` }} /></span>
                  )}
                  <ChevronDown size={16} aria-hidden="true" className="ins-chev" />
                </button>
                {on && (
                  <div className="ins-body">
                    <p>{it.detail}</p>
                    <table>
                      <tbody>
                        {it.evidence.map((e) => (
                          <tr key={e.label}><th>{e.label}</th><td>{e.value}</td><td><Prov k={e.prov} /></td></tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="ins-method"><strong>How:</strong> {it.method}</p>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */

type Quality = {
  mqi?: number | null; confidence?: number; components?: Record<string, number>; weights?: Record<string, number>;
  unavailable?: string[]; version?: string; validation?: string; reps_used?: number;
};

const COMPONENT_LABEL: Record<string, string> = {
  symmetry: "Left–right symmetry",
  rom_proxy_vs_baseline: "Range against baseline",
  temporal_consistency: "Timing consistency",
  smoothness: "Smoothness (SPARC)",
  force_consistency: "Heel-load consistency",
  repetition_consistency: "Repetition consistency",
};

/** The movement quality index, opened up: each component, its weight, and what was missing. */
export function QualityBreakdown({ analyses }: { analyses: Analyses }) {
  const sides = (["LEFT", "RIGHT"] as Side[]).filter((s) => analyses[s]);
  if (!sides.length) return null;
  return (
    <section className="mq" aria-label="Movement quality index breakdown">
      <header>
        <h3>Movement quality index, opened up <Prov k="estimate" label="Research metric" /></h3>
        <p>A weighted composite of simple signal properties (mqi-proto). Shown with every component so the score is never a black box. Not clinically validated.</p>
      </header>
      <div className="mq-cols">
        {sides.map((side) => {
          const q = (analyses[side]!.session_assessment?.quality ?? {}) as Quality;
          const comps = Object.entries(q.components ?? {});
          return (
            <div key={side} className={`mq-col ${side === "LEFT" ? "l" : "r"}`}>
              <div className="mq-head">
                <span>{side === "LEFT" ? "Left limb" : "Right limb"}</span>
                <strong>{q.mqi != null ? q.mqi.toFixed(1) : "–"}</strong>
                <small>confidence {q.confidence != null ? q.confidence.toFixed(2) : "–"}, {q.reps_used ?? 0} reps</small>
              </div>
              <ul>
                {comps.map(([k, v]) => (
                  <li key={k}>
                    <span>{COMPONENT_LABEL[k] ?? k}</span>
                    <i><b style={{ width: `${Math.max(0, Math.min(1, v)) * 100}%` }} /></i>
                    <em>{v.toFixed(2)}</em>
                  </li>
                ))}
                {(q.unavailable ?? []).map((k) => (
                  <li key={k} className="is-off">
                    <span>{COMPONENT_LABEL[k] ?? k}</span>
                    <i />
                    <em><Prov k="unavailable" label="n/a" /></em>
                  </li>
                ))}
              </ul>
              <p className="mq-foot">{q.version ?? "mqi"}, equal weights, validation: {(q.validation ?? "NOT_VALIDATED").toLowerCase().replace(/_/g, " ")}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

const MEASURES = [
  { key: "rom", label: "Range", unit: "°", get: (r: ReturnType<typeof kneeReps>[number]) => r.rom_proxy_deg, prov: "derived" as ProvKind },
  { key: "vel", label: "Peak angular speed", unit: "°/s", get: (r: ReturnType<typeof kneeReps>[number]) => r.peak_velocity_dps, prov: "derived" as ProvKind },
  { key: "sparc", label: "Smoothness (SPARC)", unit: "", get: (r: ReturnType<typeof kneeReps>[number]) => r.smoothness_sparc, prov: "derived" as ProvKind },
  { key: "force", label: "Heel peak (ADC)", unit: "", get: (r: ReturnType<typeof kneeReps>[number]) => r.force_peak, prov: "measured" as ProvKind },
];

/** Every repetition, left and right side by side, for one measure at a time. */
export function RepEvidence({ analyses }: { analyses: Analyses }) {
  const c = useChartColors();
  const [mk, setMk] = useState("rom");
  const m = MEASURES.find((x) => x.key === mk)!;
  const L = kneeReps(analyses.LEFT);
  const R = kneeReps(analyses.RIGHT);
  const n = Math.max(L.length, R.length);
  const data = Array.from({ length: n }, (_, i) => ({
    rep: i + 1,
    L: L[i] ? m.get(L[i]) : null,
    R: R[i] ? m.get(R[i]) : null,
  }));
  if (!n) return null;
  return (
    <section className="rx" aria-label="Repetition by repetition">
      <header>
        <div>
          <h3>Repetition by repetition</h3>
          <p>Each bar is one detected repetition. Left and right reps are paired by order, not by time.</p>
        </div>
        <div className="rx-tabs" role="tablist" aria-label="Measure">
          {MEASURES.map((x) => (
            <button key={x.key} type="button" role="tab" aria-selected={mk === x.key} onClick={() => setMk(x.key)}>{x.label}</button>
          ))}
        </div>
      </header>
      <div className="rx-meta"><Prov k={m.prov} /> {m.key === "force" ? "Raw heel signal, normalised 0–1, uncalibrated." : m.key === "sparc" ? "Closer to zero is smoother." : "Per repetition, from the server's peak detector."}</div>
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -14 }} barGap={1} barCategoryGap="22%">
          <CartesianGrid stroke={c.grid} vertical={false} />
          <XAxis dataKey="rep" tick={{ fill: c.tick, fontSize: 11 }} stroke={c.grid} interval="preserveStartEnd" />
          <YAxis tick={{ fill: c.tick, fontSize: 11 }} stroke={c.grid} />
          <ReferenceLine y={0} stroke={c.grid} />
          <Tooltip contentStyle={tooltipStyle} labelFormatter={(v) => `Repetition ${v}`}
            formatter={(v: number, k: string) => [`${typeof v === "number" ? v.toFixed(m.key === "sparc" || m.key === "force" ? 2 : 1) : v}${m.unit}`, k === "L" ? "Left" : "Right"]} />
          <Bar dataKey="L" fill={c.left} radius={[3, 3, 0, 0]} isAnimationActive={false} />
          <Bar dataKey="R" fill={c.right} radius={[3, 3, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </section>
  );
}

/* ------------------------------------------------------------------ */

/** Heel loading, left against right: a centred asymmetry bar and the two force traces. */
export function LoadSymmetry({ legs, analyses }: { legs: Partial<Record<Side, LegMotion>>; analyses: Analyses }) {
  const fl = repStats(kneeReps(analyses.LEFT)).forceMean;
  const fr = repStats(kneeReps(analyses.RIGHT)).forceMean;
  const a = asymmetryPct(fl, fr);
  const traces = (["LEFT", "RIGHT"] as Side[]).map((s) => legs[s]?.force ? { side: s, m: legs[s]! } : null).filter(Boolean) as { side: Side; m: LegMotion }[];
  const W = 600;
  const H = 120;
  const T = Math.max(1, ...traces.map((x) => x.m.duration));
  const path = (m: LegMotion) => {
    const step = Math.max(1, Math.floor(m.t.length / 600));
    let d = "";
    for (let i = 0; i < m.t.length; i += step) {
      const x = (m.t[i] / T) * W;
      const y = H - Math.max(0, Math.min(1, m.force![i])) * (H - 6) - 3;
      d += `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
    }
    return d;
  };
  return (
    <section className="ld" aria-label="Heel loading, left against right">
      <header>
        <h3>Heel loading <Prov k="measured" label="Measured, uncalibrated" /></h3>
        <p>Force-sensitive resistor under each heel. Compare the sides and the shape over time; the values are not in newtons.</p>
      </header>
      {a == null && !traces.length ? (
        <p className="ins-empty"><Prov k="unavailable" /> No heel signal in this test.</p>
      ) : (
        <>
          <div className="ld-bar" role="img" aria-label={a == null ? "Asymmetry unavailable" : `Heel load asymmetry ${a.toFixed(0)} percent ${a > 0 ? "left" : "right"} larger`}>
            <span className="ld-end l">Left larger</span>
            <div className="ld-track">
              <i className="ld-mid" />
              {[-30, -15, 15, 30].map((g) => <i key={g} className="ld-grid" style={{ left: `${50 - (g / 60) * 50}%` }} />)}
              {a != null && (
                <b className={a > 0 ? "l" : "r"} style={a > 0
                  ? { right: "50%", width: `${Math.min(50, (Math.abs(a) / 60) * 50)}%` }
                  : { left: "50%", width: `${Math.min(50, (Math.abs(a) / 60) * 50)}%` }} />
              )}
            </div>
            <span className="ld-end r">Right larger</span>
          </div>
          <p className="ld-read">
            {a == null ? "Asymmetry needs a heel signal on both sides." : `${Math.abs(a).toFixed(0)}% ${a > 0 ? "more on the left" : "more on the right"} (mean peak per repetition: L ${fl?.toFixed(2) ?? "–"}, R ${fr?.toFixed(2) ?? "–"})`}
          </p>
          {traces.length > 0 && (
            <svg className="ld-traces" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
              {[0.25, 0.5, 0.75].map((g) => <line key={g} x1="0" x2={W} y1={H * g} y2={H * g} className="ld-gl" />)}
              {traces.map(({ side, m }) => <path key={side} d={path(m)} className={side === "LEFT" ? "l" : "r"} />)}
            </svg>
          )}
          {traces.length > 0 && <div className="ld-axis"><span>0 s</span><span>{Math.round(T)} s</span></div>}
        </>
      )}
    </section>
  );
}
