"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Prov } from "@/components/ui/Prov";
import { sampleLeg, type LegMotion } from "@/lib/api/replay";

type Side = "LEFT" | "RIGHT";
type Mode = "live" | "whole";

const WINDOW_S = 10;
const PAD = { left: 40, right: 62, top: 14, bottom: 26 };

/** A round step for axis ticks: about `count` ticks across `span`. */
function step(span: number, count: number, options: number[]) {
  return options.find((s) => span / s <= count) ?? options[options.length - 1];
}

/**
 * Knee flexion against time for both legs, drawn up to the playhead as the
 * replay plays. "Live" scrolls a 10 s window like a monitor; "Whole test"
 * shows the full test and reveals it as the playhead moves.
 */
export function LiveKneeTrace({ legs, now, duration, onSeek, operated }: {
  legs: Partial<Record<Side, LegMotion>>;
  now: number;
  duration: number;
  onSeek: (t: number) => void;
  operated: Side | null;
}) {
  const [mode, setMode] = useState<Mode>("live");
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 560, h: 300 });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const sides = (["LEFT", "RIGHT"] as Side[]).filter((s) => legs[s]);

  // Fixed y range for the whole test, so the axis never jumps while playing.
  const [yMin, yMax] = useMemo(() => {
    let lo = 0;
    let hi = 90;
    for (const m of [legs.LEFT, legs.RIGHT]) {
      if (!m) continue;
      for (const v of m.knee) {
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
    return [Math.max(-30, Math.floor(lo / 15) * 15), Math.ceil((hi + 5) / 15) * 15];
  }, [legs]);

  const span = mode === "live" ? Math.min(WINDOW_S, Math.max(duration, 1)) : Math.max(duration, 1);
  const x0 = mode === "live" ? Math.max(0, Math.min(now - span * 0.94, duration - span)) : 0;
  const x1 = x0 + span;

  const { w, h } = size;
  const pw = Math.max(10, w - PAD.left - PAD.right);
  const ph = Math.max(10, h - PAD.top - PAD.bottom);
  const X = (t: number) => PAD.left + ((t - x0) / span) * pw;
  const Y = (v: number) => PAD.top + (1 - (v - yMin) / (yMax - yMin)) * ph;

  // One leg's path between two times (inclusive), with the exact value at the ends.
  const path = (m: LegMotion, from: number, to: number) => {
    if (to <= from) return "";
    const pts: string[] = [`${X(from).toFixed(1)},${Y(sampleLeg(m, from).knee).toFixed(1)}`];
    for (let i = 0; i < m.t.length; i++) {
      const t = m.t[i];
      if (t <= from) continue;
      if (t >= to) break;
      pts.push(`${X(t).toFixed(1)},${Y(m.knee[i]).toFixed(1)}`);
    }
    pts.push(`${X(to).toFixed(1)},${Y(sampleLeg(m, to).knee).toFixed(1)}`);
    return "M" + pts.join("L");
  };

  const head = Math.min(now, x1);
  const yTick = step(yMax - yMin, 7, [15, 30, 45, 60]);
  const xTick = step(span, 8, [1, 2, 5, 10, 15, 20, 30, 60, 120]);
  const yTicks: number[] = [];
  for (let v = yMin; v <= yMax + 0.01; v += yTick) yTicks.push(v);
  const xTicks: number[] = [];
  for (let t = Math.ceil(x0 / xTick) * xTick; t <= x1 + 0.01; t += xTick) xTicks.push(t);

  // Value labels at the head, pushed apart when the two legs are close.
  const values = sides.map((s) => ({ side: s, v: sampleLeg(legs[s]!, now).knee }));
  const labelY: Record<string, number> = {};
  values.forEach(({ side, v }) => { labelY[side] = Y(v); });
  if (values.length === 2) {
    const [a, b] = values;
    const gap = labelY[a.side] - labelY[b.side];
    if (Math.abs(gap) < 20) {
      const mid = (labelY[a.side] + labelY[b.side]) / 2;
      const upper = a.v >= b.v ? a.side : b.side;
      const lower = upper === a.side ? b.side : a.side;
      labelY[upper] = mid - 10;
      labelY[lower] = mid + 10;
    }
  }

  const seekFrom = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    const t = x0 + ((clientX - r.left - PAD.left) / pw) * span;
    onSeek(Math.max(0, Math.min(duration, t)));
  };
  const dragging = useRef(false);

  const diff = values.length === 2 ? Math.abs(values[0].v - values[1].v) : null;
  const name = (s: Side) => (s === "LEFT" ? "Left" : "Right");

  return (
    <section className="lt" aria-label="Knee flexion over time">
      <header className="lt-head">
        <div>
          <h3>Knee flexion over time <Prov k="derived" /></h3>
          <p>
            {sides.length === 2 ? "Both knees, drawn as the replay plays." : "Drawn as the replay plays."}
            {diff != null && <> Difference now <strong className="mono">{diff.toFixed(1)}°</strong>.</>}
          </p>
        </div>
        <div className="sl-mode" role="group" aria-label="Time range">
          <button type="button" aria-pressed={mode === "live"} onClick={() => setMode("live")}>Live {WINDOW_S} s</button>
          <button type="button" aria-pressed={mode === "whole"} onClick={() => setMode("whole")}>Whole test</button>
        </div>
      </header>

      <div className="lt-plot" ref={box}
        onPointerDown={(e) => { dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); seekFrom(e.clientX); }}
        onPointerMove={(e) => { if (dragging.current) seekFrom(e.clientX); }}
        onPointerUp={() => { dragging.current = false; }}
        onPointerCancel={() => { dragging.current = false; }}>
        <svg width={w} height={h} role="img"
          aria-label={values.map(({ side, v }) => `${name(side)} knee ${v.toFixed(0)} degrees`).join(", ") + ` at ${now.toFixed(1)} seconds`}>
          <defs>
            <clipPath id="lt-clip"><rect x={PAD.left} y={0} width={pw} height={h} /></clipPath>
          </defs>

          {yTicks.map((v) => (
            <g key={`y${v}`}>
              <line x1={PAD.left} x2={PAD.left + pw} y1={Y(v)} y2={Y(v)} className={v === 0 ? "lt-zero" : "lt-grid"} />
              <text x={PAD.left - 8} y={Y(v) + 4} className="lt-tick" textAnchor="end">{v}°</text>
            </g>
          ))}
          {xTicks.map((t) => (
            <g key={`x${t}`}>
              <line x1={X(t)} x2={X(t)} y1={PAD.top} y2={PAD.top + ph} className="lt-grid" />
              <text x={X(t)} y={h - 8} className="lt-tick" textAnchor="middle">{t} s</text>
            </g>
          ))}

          <g clipPath="url(#lt-clip)">
            {sides.map((s) => {
              const m = legs[s]!;
              const cls = s === "LEFT" ? "l" : "r";
              const past = path(m, x0, head);
              return (
                <g key={s} className={`lt-leg ${cls}`}>
                  {mode === "whole" && <path d={path(m, head, x1)} className="lt-ghost" />}
                  {past && <path d={`${past}L${X(head).toFixed(1)},${Y(yMin).toFixed(1)}L${X(x0).toFixed(1)},${Y(yMin).toFixed(1)}Z`} className="lt-area" />}
                  <path d={past} className={`lt-line${operated === s ? " is-involved" : ""}`} />
                  {m.reps.filter((r) => r.t >= x0 && r.t <= head).map((r) => (
                    <circle key={r.t} cx={X(r.t)} cy={Y(r.peak)} r={3.2} className="lt-rep">
                      <title>{`${name(s)} bend peak ${r.peak.toFixed(0)}° at ${r.t.toFixed(1)} s`}</title>
                    </circle>
                  ))}
                </g>
              );
            })}
          </g>

          <line x1={X(head)} x2={X(head)} y1={PAD.top} y2={PAD.top + ph} className="lt-head-line" />
          {values.map(({ side, v }) => {
            const cls = side === "LEFT" ? "l" : "r";
            return (
              <g key={side} className={`lt-leg ${cls}`}>
                <circle cx={X(head)} cy={Y(v)} r={5} className="lt-dot" />
                <g transform={`translate(${X(head) + 9},${labelY[side]})`}>
                  <rect x={0} y={-10} width={50} height={20} rx={5} className="lt-pill" />
                  <text x={25} y={4} textAnchor="middle" className="lt-pill-text">{side === "LEFT" ? "L" : "R"} {v.toFixed(0)}°</text>
                </g>
              </g>
            );
          })}
        </svg>
      </div>

      <p className="lt-foot">
        <span><i className="k-l" />Left knee</span>
        <span><i className="k-r" />Right knee</span>
        <span><i className="k-dot" />Bend peaks the replay counted</span>
        <span>Knee flexion = thigh tilt + shank tilt, from the standing calibration.</span>
      </p>
    </section>
  );
}
