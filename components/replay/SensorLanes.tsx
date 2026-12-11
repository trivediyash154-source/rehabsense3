"use client";

import { useMemo, useRef, useState } from "react";
import { Prov, type ProvKind } from "@/components/ui/Prov";
import type { LegMotion } from "@/lib/api/replay";

type Side = "LEFT" | "RIGHT";
type Series = { side: Side; label: string; data: Float32Array; motion: LegMotion };
type Lane = { id: string; name: string; unit: string; prov: ProvKind; note: string; series: Series[]; fixed?: [number, number]; tall?: boolean };

const W = 1000;

/** Linear interpolation of one channel at time t. */
function valueAt(m: LegMotion, data: Float32Array, t: number): number {
  const ts = m.t;
  if (t <= ts[0]) return data[0];
  const n = ts.length;
  if (t >= ts[n - 1]) return data[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ts[mid] <= t) lo = mid; else hi = mid; }
  const f = (t - ts[lo]) / (ts[hi] - ts[lo] || 1);
  return data[lo] + (data[hi] - data[lo]) * f;
}

/**
 * Every sensor stream of a test on its own lane, locked to one playhead, in
 * the manner of a lab acquisition suite: knee flexion (derived), segment
 * tilts (derived from IMU fusion), angular speed and acceleration magnitudes
 * (measured), heel force (measured, uncalibrated). Click or drag on any lane
 * to move the playhead.
 */
export function SensorLanes({ legs, now, duration, onSeek }: {
  legs: Partial<Record<Side, LegMotion>>;
  now: number;
  duration: number;
  onSeek: (t: number) => void;
}) {
  const [windowed, setWindowed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const lanes = useMemo<Lane[]>(() => {
    const L = legs.LEFT;
    const R = legs.RIGHT;
    const both = (pick: (m: LegMotion) => Float32Array | null, label: (s: Side) => string): Series[] =>
      ([[L, "LEFT"], [R, "RIGHT"]] as const).flatMap(([m, side]) => (m && pick(m) ? [{ side, label: label(side), data: pick(m)!, motion: m }] : []));
    const out: Lane[] = [
      { id: "knee", name: "Knee flexion", unit: "°", prov: "derived", note: "shank tilt + thigh tilt", series: both((m) => m.knee, (s) => (s === "LEFT" ? "L" : "R")), tall: true },
      { id: "thigh", name: "Thigh tilt", unit: "°", prov: "derived", note: "IMU fusion, from standing", series: both((m) => m.thigh, (s) => (s === "LEFT" ? "L" : "R")) },
      { id: "shank", name: "Shank tilt", unit: "°", prov: "derived", note: "IMU fusion, from standing", series: both((m) => m.shank, (s) => (s === "LEFT" ? "L" : "R")) },
      { id: "gyro", name: "Shank angular speed", unit: "°/s", prov: "measured", note: "|ω|, bias-corrected", series: both((m) => m.shankGyro, (s) => (s === "LEFT" ? "L" : "R")) },
      { id: "tgyro", name: "Thigh angular speed", unit: "°/s", prov: "measured", note: "|ω|, bias-corrected", series: both((m) => m.thighGyro, (s) => (s === "LEFT" ? "L" : "R")) },
      { id: "acc", name: "Shank acceleration", unit: "g", prov: "measured", note: "|a|, calibrated", series: both((m) => m.shankAcc, (s) => (s === "LEFT" ? "L" : "R")) },
      { id: "force", name: "Heel force", unit: "", prov: "measured", note: "FSR, ADC 0–1, uncalibrated", series: both((m) => m.force, (s) => (s === "LEFT" ? "L" : "R")), fixed: [0, 1] },
    ];
    return out;
  }, [legs]);

  const a0 = windowed ? Math.max(0, now - 6) : 0;
  const a1 = windowed ? Math.max(12, now + 6) : Math.max(1, duration);
  const span: [number, number] = [a0, a1];
  const x = (t: number) => ((t - span[0]) / (span[1] - span[0])) * W;
  const playX = Math.max(0, Math.min(1, (now - span[0]) / (span[1] - span[0])));

  const seekFromEvent = (clientX: number) => {
    const el = box.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const plot = el.querySelector(".sl-plot") as HTMLElement | null;
    const pr = plot?.getBoundingClientRect() ?? r;
    const f = Math.max(0, Math.min(1, (clientX - pr.left) / pr.width));
    onSeek(span[0] + f * (span[1] - span[0]));
  };

  const ticks = useMemo(() => {
    const len = a1 - a0;
    const step = len > 150 ? 30 : len > 60 ? 10 : len > 20 ? 5 : 2;
    const out: number[] = [];
    for (let v = Math.ceil(a0 / step) * step; v <= a1; v += step) out.push(v);
    return out;
  }, [a0, a1]);

  return (
    <section className="sl" aria-label="Synchronised sensor streams">
      <header className="sl-head">
        <div>
          <h3>Sensor streams, synchronised</h3>
          <p>One lane per channel, both limbs, one playhead. Click or drag a lane to move through the test.</p>
        </div>
        <div className="sl-mode" role="group" aria-label="Time window">
          <button type="button" aria-pressed={!windowed} onClick={() => setWindowed(false)}>Whole test</button>
          <button type="button" aria-pressed={windowed} onClick={() => setWindowed(true)}>12 s window</button>
        </div>
      </header>

      <div
        className="sl-lanes"
        ref={box}
        onPointerDown={(e) => { dragging.current = true; (e.target as HTMLElement).setPointerCapture?.(e.pointerId); seekFromEvent(e.clientX); }}
        onPointerMove={(e) => { if (dragging.current) seekFromEvent(e.clientX); }}
        onPointerUp={() => { dragging.current = false; }}
      >
        {lanes.map((lane) => {
          if (!lane.series.length) {
            return (
              <div key={lane.id} className="sl-lane is-off">
                <div className="sl-meta"><strong>{lane.name}</strong><Prov k="unavailable" /></div>
                <div className="sl-plot" />
              </div>
            );
          }
          let lo = Infinity, hi = -Infinity;
          for (const s of lane.series) {
            const step = Math.max(1, Math.floor(s.data.length / 1500));
            for (let i = 0; i < s.data.length; i += step) { const v = s.data[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
          }
          if (lane.fixed) [lo, hi] = [Math.min(lane.fixed[0], lo), Math.max(lane.fixed[1], hi)];
          if (hi - lo < 1e-6) { hi = lo + 1; }
          const pad = (hi - lo) * 0.08;
          lo -= pad; hi += pad;
          const H = lane.tall ? 96 : 54;
          const y = (v: number) => H - ((v - lo) / (hi - lo)) * H;
          const paths = lane.series.map((s) => {
            const m = s.motion;
            let d = "";
            const n = m.t.length;
            const step = Math.max(1, Math.floor(n / (windowed ? 400 : 900)));
            let started = false;
            for (let i = 0; i < n; i += step) {
              const t = m.t[i];
              if (t < span[0] - 1 || t > span[1] + 1) continue;
              d += `${started ? "L" : "M"}${x(t).toFixed(1)},${y(s.data[i]).toFixed(1)}`;
              started = true;
            }
            return { side: s.side, d };
          });
          return (
            <div key={lane.id} className={`sl-lane ${lane.tall ? "is-tall" : ""}`}>
              <div className="sl-meta">
                <strong>{lane.name}</strong>
                <span className="sl-note">{lane.note}</span>
                <span className="sl-vals">
                  {lane.series.map((s) => (
                    <b key={s.side} className={s.side === "LEFT" ? "l" : "r"}>
                      {s.label} {valueAt(s.motion, s.data, now).toFixed(lane.unit === "g" || lane.unit === "" ? 2 : 0)}{lane.unit}
                    </b>
                  ))}
                </span>
                <Prov k={lane.prov} />
              </div>
              <div className="sl-plot">
                <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ height: H }} aria-hidden="true">
                  {ticks.map((t) => <line key={t} x1={x(t)} x2={x(t)} y1={0} y2={H} className="sl-grid" />)}
                  {lo < 0 && hi > 0 && <line x1={0} x2={W} y1={y(0)} y2={y(0)} className="sl-zero" />}
                  {paths.map((p) => <path key={p.side} d={p.d} className={p.side === "LEFT" ? "l" : "r"} />)}
                </svg>
              </div>
            </div>
          );
        })}
        <div className="sl-axis">
          <div className="sl-meta" />
          <div className="sl-plot">
            {ticks.map((t) => <span key={t} style={{ left: `${(x(t) / W) * 100}%` }}>{Math.round(t)} s</span>)}
          </div>
        </div>
        <div className="sl-playhead" style={{ "--x": playX } as React.CSSProperties} aria-hidden="true"><i /></div>
      </div>
    </section>
  );
}
