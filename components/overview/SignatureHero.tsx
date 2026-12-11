"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Dumbbell, PersonStanding, Pause, Play, RotateCcw } from "lucide-react";
import { useTheme } from "@/components/ui/Providers";
import { Prov } from "@/components/ui/Prov";
import { sampleLeg, type LegMotion, type Recording } from "@/lib/api/replay";
import { bilateral, cyclogramStats, intraLimb, type Pair } from "@/lib/biomech";
import { metricsFrom } from "@/lib/exercisePlan";
import { recordingTitle, sourceLabel } from "@/components/replay/ReplayStudio";
import type { CycloView } from "@/components/viz/Cyclogram3D";

const Cyclogram3D = dynamic(() => import("@/components/viz/Cyclogram3D"), { ssr: false, loading: () => <div className="kz-fallback" /> });
const KneeScene = dynamic(() => import("@/components/replay/KneeScene"), { ssr: false, loading: () => <div className="kz-fallback" /> });

type Side = "LEFT" | "RIGHT";
const SPEEDS = [0.5, 1, 2, 4] as const;
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const deg = (v: number | null | undefined, d = 1) => (v == null || !Number.isFinite(v) ? "–" : `${v.toFixed(d)}°`);

/**
 * The overview's centrepiece: the recorded test replayed on two 3D legs that
 * bend exactly as measured, with the bilateral cyclogram (left knee against
 * right knee, through time) as a second view. Transport controls and the
 * readouts follow the playhead. One-limb tests plot thigh against shank.
 */
export function SignatureHero({ items, index, onIndex, legs, state }: {
  items: Recording[];
  index: number;
  onIndex: (i: number) => void;
  legs: Partial<Record<Side, LegMotion>>;
  state: "idle" | "loading" | "ready" | "error";
}) {
  const rec = items[index];
  const { theme } = useTheme();
  const [view, setView] = useState<CycloView | "legs">("legs");
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(2);
  const time = useRef(0);
  const [now, setNow] = useState(0);

  const both = legs.LEFT && legs.RIGHT;
  const single = (legs.LEFT ?? legs.RIGHT) || null;
  const pair: Pair | null = useMemo(() => {
    if (both) return bilateral(legs.LEFT!, legs.RIGHT!);
    if (single) return intraLimb(single);
    return null;
  }, [both, single, legs.LEFT, legs.RIGHT]);
  const stats = useMemo(() => (pair && both ? cyclogramStats(pair) : null), [pair, both]);
  const duration = pair ? pair.t[pair.t.length - 1] : 0;
  const metrics = metricsFrom(rec);

  useEffect(() => { time.current = 0; setNow(0); }, [rec?.id]);

  useEffect(() => {
    if (state !== "ready" || !duration) return;
    let raf = 0;
    let last = performance.now();
    let ui = 0;
    const tick = (ts: number) => {
      const dt = (ts - last) / 1000;
      last = ts;
      if (playing) {
        time.current += dt * speed;
        if (time.current > duration) time.current = 0;
      }
      if (ts - ui > 90) { ui = ts; setNow(time.current); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [state, playing, speed, duration]);

  const seek = useCallback((t: number) => { time.current = Math.max(0, Math.min(duration, t)); setNow(time.current); }, [duration]);

  const at = (side: Side) => (legs[side] ? sampleLeg(legs[side]!, now) : null);
  const l = at("LEFT");
  const r = at("RIGHT");
  const pct = duration ? (now / duration) * 100 : 0;
  const axes = both
    ? { x: "Left knee flexion", y: "Right knee flexion" }
    : { x: "Thigh tilt", y: "Shank tilt", intra: (single?.leg ?? "LEFT") as Side };

  return (
    <section className="sg" aria-label="Bilateral movement signature">
      <div className="sg-stage">
        <div className="sg-canvas">
          {state === "ready" && pair && view === "legs" ? (
            <KneeScene legs={legs} timeRef={time} operated={rec.operated_leg} theme={theme === "light" ? "light" : "dark"} view="three-quarter" />
          ) : state === "ready" && pair && view !== "legs" ? (
            <Cyclogram3D pair={pair} timeRef={time} theme={theme === "light" ? "light" : "dark"} view={view} axes={axes} />
          ) : (
            <div className="kz-fallback">{state === "error" ? "This test has no knee data to plot." : "Loading the recorded streams…"}</div>
          )}
        </div>

        <div className="sg-top">
          <div className="sg-pick">
            <button type="button" onClick={() => onIndex(index + 1)} disabled={index >= items.length - 1} aria-label="Older test">
              <ChevronLeft size={15} aria-hidden="true" />
            </button>
            <span>
              <strong>{index === 0 ? "Latest test" : `Test ${items.length - index} of ${items.length}`}</strong>
              <small>{recordingTitle(rec)}</small>
            </span>
            <button type="button" onClick={() => onIndex(index - 1)} disabled={index <= 0} aria-label="Newer test">
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          </div>
          <div className="sg-views" role="group" aria-label="Plot view">
            <button type="button" aria-pressed={view === "legs"} onClick={() => setView("legs")}>Legs</button>
            <button type="button" aria-pressed={view === "oblique"} onClick={() => setView("oblique")}>Cyclogram 3D</button>
            <button type="button" aria-pressed={view === "cyclogram"} onClick={() => setView("cyclogram")}>Angle–angle</button>
          </div>
        </div>

        <div className="sg-key" aria-hidden="true">
          {view === "legs" ? (
            <>
              <span><i className="k-l" />Left leg</span>
              <span><i className="k-r" />Right leg</span>
              <span>Numbers on the knees: flexion now</span>
            </>
          ) : both ? (
            <>
              <span><i className="k-l" />Left bent more</span>
              <span><i className="k-e" />Within a few degrees</span>
              <span><i className="k-r" />Right bent more</span>
              <span><i className="k-w" />2D cyclogram on the far wall</span>
            </>
          ) : (
            <span><i className={single?.leg === "RIGHT" ? "k-r" : "k-l"} />Thigh against shank, one limb</span>
          )}
        </div>

        <div className="sg-transport">
          <button type="button" className="sg-play" onClick={() => setPlaying((p) => !p)} aria-label={playing ? "Pause" : "Play"}>
            {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
          </button>
          <button type="button" className="sg-icon" onClick={() => seek(0)} aria-label="Back to the start"><RotateCcw size={14} aria-hidden="true" /></button>
          <div className="sg-scrub">
            <div className="sg-marks" aria-hidden="true">
              {(["LEFT", "RIGHT"] as Side[]).map((side) =>
                legs[side]?.reps.map((x, i) => (
                  <i key={`${side}${i}`} className={side === "LEFT" ? "l" : "r"} style={{ left: `${(x.t / Math.max(1, duration)) * 100}%` }} />
                )),
              )}
            </div>
            <input type="range" min={0} max={Math.max(0.1, duration)} step={0.05} value={now}
              onChange={(e) => seek(Number(e.target.value))} aria-label="Position in the test"
              style={{ "--pct": `${pct}%` } as React.CSSProperties} />
          </div>
          <span className="sg-time">{fmt(now)} / {fmt(duration)}</span>
          <button type="button" className="sg-speed" onClick={() => setSpeed((s) => SPEEDS[(SPEEDS.indexOf(s) + 1) % SPEEDS.length])}
            aria-label={`Playback speed ${speed} times`}>{speed}×</button>
        </div>
      </div>

      <aside className="sg-side">
        <header>
          <span className="sg-who">{rec.patient_name ?? "Recorded test"}</span>
          <span className="sg-src">{sourceLabel(rec.mode)}, {rec.kind === "PAIR" ? "both limbs" : "one limb"}{rec.operated_leg ? `, involved ${rec.operated_leg.toLowerCase()}` : ""}</span>
        </header>

        <div className="sg-now">
          <div className="sg-readout l">
            <span>Left knee <Prov k="derived" /></span>
            <strong>{deg(l?.knee)}</strong>
            <small>thigh {deg(l?.thigh, 0)}, shank {deg(l?.shank, 0)}</small>
          </div>
          <div className="sg-readout r">
            <span>Right knee <Prov k="derived" /></span>
            <strong>{deg(r?.knee)}</strong>
            <small>thigh {deg(r?.thigh, 0)}, shank {deg(r?.shank, 0)}</small>
          </div>
        </div>

        <dl className="sg-stats">
          <div>
            <dt>Distance from L = R</dt>
            <dd>{stats ? `${stats.deviation.toFixed(1)}°` : "–"}</dd>
            <small>mean of |L − R| ÷ √2</small>
          </div>
          <div>
            <dt>Correlation, L vs R</dt>
            <dd>{stats ? stats.r.toFixed(2) : "–"}</dd>
            <small>Pearson r at zero lag</small>
          </div>
          <div>
            <dt>Best-fit lag</dt>
            <dd>{stats ? `${stats.lag >= 0 ? "+" : ""}${stats.lag.toFixed(1)} s` : "–"}</dd>
            <small>{stats ? (stats.lag >= 0 ? "right follows left" : "left follows right") : "needs both limbs"}</small>
          </div>
          <div>
            <dt>Limb symmetry index</dt>
            <dd>{metrics.lsi != null ? `${metrics.lsi}%` : "–"}</dd>
            <small>involved ÷ other, mean range</small>
          </div>
        </dl>
        <p className="sg-tagline"><Prov k="derived" /> All four come from the two knee-angle streams replayed on the left.</p>

        <div className="sg-actions">
          <Link href={`/workspace/live?rec=${rec.id}`} className="button"><PersonStanding size={15} aria-hidden="true" /> Live graph and sensor lanes</Link>
          <Link href={`/workspace/exercises?rec=${rec.id}`} className="button button-outline"><Dumbbell size={15} aria-hidden="true" /> Exercises for this test</Link>
        </div>
        <p className="sg-method">
          Knee flexion = shank tilt + thigh tilt from the standing calibration (derived; not compared against a goniometer yet).
          The two boards&apos; streams are aligned at their first sample, so the lag also contains any start-time offset.
        </p>
      </aside>
    </section>
  );
}
