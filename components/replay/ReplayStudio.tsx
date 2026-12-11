"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FileDown, Pause, Play, RotateCcw } from "lucide-react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useTheme } from "@/components/ui/Providers";
import { useChartColors, tooltipStyle } from "@/components/movement/Charts";
import { useApi } from "@/lib/api/movement";
import { useData } from "@/lib/api/DataProvider";
import {
  legMotionFromTrace,
  progressAt,
  replayApi,
  sampleLeg,
  type LegMotion,
  type Recording,
} from "@/lib/api/replay";
import type { CameraView } from "./KneeScene";

const KneeScene = dynamic(() => import("./KneeScene"), {
  ssr: false,
  loading: () => <div className="kz-fallback">Loading the 3D view…</div>,
});

type Side = "LEFT" | "RIGHT";
const SPEEDS = [0.5, 1, 2] as const;

export function recordingTitle(r: Recording): string {
  const d = r.started_at ? new Date(r.started_at) : null;
  const when = d
    ? d.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : "Undated";
  return `${when}, ${r.kind === "PAIR" ? "both legs" : `${(r.legs[0]?.leg ?? "").toLowerCase()} leg`}`;
}

export function sourceLabel(mode: string | null): string {
  if (mode === "UNVERIFIED" || mode === "LIVE") return "Real ESP32";
  if (mode === "SIMULATED") return "Simulated";
  return "Recorded";
}

/** Load both legs of a recording as motion tracks. */
export function useRecordingMotion(rec: Recording | null) {
  const [legs, setLegs] = useState<Partial<Record<Side, LegMotion>>>({});
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  useEffect(() => {
    if (!rec) return;
    let alive = true;
    setState("loading");
    Promise.all(rec.legs.map((g) => replayApi.trace(g.session_id).then((t) => legMotionFromTrace(t, g.leg))))
      .then((motions) => {
        if (!alive) return;
        const out: Partial<Record<Side, LegMotion>> = {};
        motions.forEach((m) => { if (m) out[m.leg] = m; });
        setLegs(out);
        setState(Object.keys(out).length ? "ready" : "error");
      })
      .catch(() => alive && setState("error"));
    return () => { alive = false; };
  }, [rec]);
  return { legs, state };
}

/**
 * The replay studio: pick a recorded test, watch both legs bend in 3D exactly
 * as recorded, scrub to any moment, and read each leg's angles at that moment.
 */
export function ReplayStudio() {
  const { patient } = useData();
  const list = useApi(() => replayApi.recordings(null), []);
  const recordings = useMemo(() => {
    const items = list.data?.items ?? [];
    // The selected patient's recordings first.
    return patient ? [...items.filter((r) => r.patient_id === patient.id), ...items.filter((r) => r.patient_id !== patient.id)] : items;
  }, [list.data, patient]);
  const params = useSearchParams();
  const [chosen, setChosen] = useState<number | null>(Number(params.get("rec")) || null);
  const rec = recordings.find((r) => r.id === chosen) ?? recordings[0] ?? null;

  if (list.loading && !list.data) return <div className="rp-empty">Loading recordings…</div>;
  if (list.error) {
    return (
      <div className="rp-empty">
        Could not load the recordings: {list.error}.{" "}
        <button type="button" className="rp-link" onClick={list.reload}>Try again</button>
      </div>
    );
  }
  if (!rec) {
    return (
      <div className="rp-empty">
        <h3>No recordings to replay yet</h3>
        <p>
          Record a test on the <Link href="/workspace/hardware" className="rp-link">Hardware page</Link>.
          When you end it, it appears here in 3D.
        </p>
      </div>
    );
  }
  return (
    <div className="rp">
      <RecordingList items={recordings} active={rec.id} onPick={setChosen} />
      <Player key={rec.id} rec={rec} />
    </div>
  );
}

function RecordingList({ items, active, onPick }: { items: Recording[]; active: number; onPick: (id: number) => void }) {
  return (
    <nav className="rp-list" aria-label="Recordings">
      <h3 className="rp-list-title">Recordings</h3>
      <ol>
        {items.map((r) => {
          const L = r.legs.find((g) => g.leg === "LEFT");
          const R = r.legs.find((g) => g.leg === "RIGHT");
          return (
            <li key={r.id}>
              <button type="button" className={r.id === active ? "is-on" : ""} aria-current={r.id === active}
                onClick={() => onPick(r.id)}>
                <span className="rp-rec-title">{recordingTitle(r)}</span>
                <span className="rp-rec-meta">
                  <span className={`rp-src ${sourceLabel(r.mode) === "Real ESP32" ? "is-real" : ""}`}>{sourceLabel(r.mode)}</span>
                  {r.patient_name && <span>{r.patient_name}</span>}
                </span>
                <span className="rp-rec-legs">
                  {L && <span className="rp-chip l">L {L.repetitions ?? 0} reps</span>}
                  {R && <span className="rp-chip r">R {R.repetitions ?? 0} reps</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function Player({ rec }: { rec: Recording }) {
  const { theme } = useTheme();
  const colors = useChartColors();
  const { legs, state } = useRecordingMotion(rec);
  const time = useRef(0);
  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [view, setView] = useState<CameraView>("three-quarter");
  const duration = Math.max(legs.LEFT?.duration ?? 0, legs.RIGHT?.duration ?? 0);

  // Advance the playhead; the 3D scene reads the ref every frame, the numbers
  // around it refresh a dozen times a second.
  useEffect(() => {
    if (state !== "ready") return;
    let raf = 0;
    let last = performance.now();
    let lastUi = 0;
    const tick = (ts: number) => {
      const dt = (ts - last) / 1000;
      last = ts;
      if (playing && duration > 0) {
        time.current += dt * speed;
        if (time.current > duration) time.current = 0;
      }
      if (ts - lastUi > 80) {
        lastUi = ts;
        setNow(time.current);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [state, playing, speed, duration]);

  const seek = useCallback((t: number) => {
    time.current = Math.min(duration, Math.max(0, t));
    setNow(time.current);
  }, [duration]);

  const chart = useMemo(() => {
    if (state !== "ready") return [];
    const step = 0.2;
    const out: { t: number; L?: number; R?: number }[] = [];
    for (let t = 0; t <= duration; t += step) {
      out.push({
        t: Math.round(t * 10) / 10,
        L: legs.LEFT ? Math.round(sampleLeg(legs.LEFT, t).knee * 10) / 10 : undefined,
        R: legs.RIGHT ? Math.round(sampleLeg(legs.RIGHT, t).knee * 10) / 10 : undefined,
      });
    }
    return out;
  }, [legs, state, duration]);

  const operated = rec.operated_leg;
  const reportHref = `/workspace/reports`;

  return (
    <div className="rp-player">
      <div className="rp-stage">
        <div className="rp-canvas">
          {state === "ready" ? (
            <KneeScene legs={legs} timeRef={time} operated={operated} theme={theme === "light" ? "light" : "dark"} view={view} />
          ) : (
            <div className="kz-fallback">{state === "error" ? "This recording has no knee data to replay." : "Loading the recording…"}</div>
          )}
        </div>
        <div className="rp-overlay-top">
          <div>
            <h2 className="rp-title">{recordingTitle(rec)}</h2>
            <p className="rp-sub">
              {sourceLabel(rec.mode)}
              {rec.patient_name ? `, ${rec.patient_name}` : ""}
              {operated ? `, involved limb ${operated.toLowerCase()}` : ""}
            </p>
          </div>
          <div className="rp-views" role="group" aria-label="Camera">
            {(["side", "front", "three-quarter"] as CameraView[]).map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>
                {v === "three-quarter" ? "3/4" : v === "side" ? "Side" : "Front"}
              </button>
            ))}
          </div>
        </div>
        <Transport now={now} duration={duration} playing={playing} speed={speed} legs={legs}
          onPlay={() => setPlaying((p) => !p)} onSeek={seek} onRestart={() => seek(0)}
          onSpeed={() => setSpeed((s) => SPEEDS[(SPEEDS.indexOf(s) + 1) % SPEEDS.length])} />
      </div>

      <div className="rp-readouts">
        {(["LEFT", "RIGHT"] as Side[]).map((side) => (
          <LegReadout key={side} side={side} motion={legs[side]} now={now} operated={operated === side} />
        ))}
        <Link href={reportHref} className="rp-report">
          <FileDown size={16} aria-hidden="true" /> Open the report for this patient
        </Link>
      </div>

      <figure className="rp-chart">
        <figcaption>Knee angle over the recording, left and right</figcaption>
        <ResponsiveContainer width="100%" height={180}>
          <LineChart data={chart} margin={{ top: 8, right: 12, bottom: 0, left: -18 }}
            onClick={(e) => { if (e && typeof e.activeLabel === "number") seek(e.activeLabel); }}>
            <CartesianGrid stroke={colors.grid} vertical={false} />
            <XAxis dataKey="t" type="number" domain={[0, Math.max(1, duration)]} tick={{ fill: colors.tick, fontSize: 11 }}
              tickFormatter={(v) => `${Math.round(v)}s`} stroke={colors.grid} />
            <YAxis tick={{ fill: colors.tick, fontSize: 11 }} unit="°" stroke={colors.grid} />
            <Tooltip contentStyle={tooltipStyle} formatter={(v: number, n: string) => [`${v}°`, n === "L" ? "Left knee" : "Right knee"]}
              labelFormatter={(l) => `${l} s`} />
            {legs.LEFT && <Line type="monotone" dataKey="L" stroke={colors.left} strokeWidth={2} dot={false} isAnimationActive={false} />}
            {legs.RIGHT && <Line type="monotone" dataKey="R" stroke={colors.right} strokeWidth={2} dot={false} isAnimationActive={false} />}
            <ReferenceLine x={Math.round(now * 10) / 10} stroke={colors.ink} strokeDasharray="3 3" />
          </LineChart>
        </ResponsiveContainer>
      </figure>
    </div>
  );
}

function fmtTime(s: number) {
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${String(r).padStart(2, "0")}`;
}

function Transport({ now, duration, playing, speed, legs, onPlay, onSeek, onRestart, onSpeed }: {
  now: number;
  duration: number;
  playing: boolean;
  speed: number;
  legs: Partial<Record<Side, LegMotion>>;
  onPlay: () => void;
  onSeek: (t: number) => void;
  onRestart: () => void;
  onSpeed: () => void;
}) {
  const pct = duration > 0 ? (now / duration) * 100 : 0;
  return (
    <div className="rp-transport">
      <button type="button" className="rp-play" onClick={onPlay} aria-label={playing ? "Pause" : "Play"}>
        {playing ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
      </button>
      <button type="button" className="rp-icon" onClick={onRestart} aria-label="Back to the start">
        <RotateCcw size={15} aria-hidden="true" />
      </button>
      <div className="rp-scrub">
        <div className="rp-marks" aria-hidden="true">
          {(["LEFT", "RIGHT"] as Side[]).map((side) =>
            legs[side]?.reps.map((r, i) => (
              <i key={`${side}${i}`} className={side === "LEFT" ? "l" : "r"} style={{ left: `${(r.t / Math.max(1, duration)) * 100}%` }} />
            )),
          )}
        </div>
        <input type="range" min={0} max={Math.max(0.1, duration)} step={0.05} value={now}
          onChange={(e) => onSeek(Number(e.target.value))} aria-label="Position in the recording"
          style={{ "--pct": `${pct}%` } as React.CSSProperties} />
      </div>
      <span className="rp-time">{fmtTime(now)} / {fmtTime(duration)}</span>
      <button type="button" className="rp-speed" onClick={onSpeed} aria-label={`Speed ${speed} times`}>{speed}×</button>
    </div>
  );
}

function LegReadout({ side, motion, now, operated }: { side: Side; motion?: LegMotion; now: number; operated: boolean }) {
  const name = side === "LEFT" ? "Left leg" : "Right leg";
  if (!motion) {
    return (
      <section className={`rp-leg rp-leg-${side.toLowerCase()} is-empty`}>
        <h3>{name}</h3>
        <p>Not recorded in this test.</p>
      </section>
    );
  }
  const s = sampleLeg(motion, now);
  const { peak, bends } = progressAt(motion, now);
  const depth = Math.max(0, Math.min(1, s.knee / Math.max(30, peak, 1)));
  return (
    <section className={`rp-leg rp-leg-${side.toLowerCase()}`}>
      <header>
        <h3>{name}</h3>
        {operated && <span className="rp-op">Involved</span>}
      </header>
      <div className="rp-knee">
        <Gonio value={s.knee} max={Math.max(90, peak)} />
        <div>
          <strong>{Math.round(s.knee)}°</strong>
          <span>knee bend now</span>
        </div>
      </div>
      <dl>
        <div><dt>Thigh</dt><dd>{Math.round(s.thigh)}°</dd></div>
        <div><dt>Shin</dt><dd>{Math.round(s.shank)}°</dd></div>
        <div><dt>Deepest so far</dt><dd>{Math.round(peak)}°</dd></div>
        <div><dt>Bends so far</dt><dd>{bends}</dd></div>
      </dl>
      <div className="rp-depth" aria-label={`Depth ${Math.round(depth * 100)} percent of the deepest bend`}>
        <i style={{ width: `${depth * 100}%` }} />
      </div>
    </section>
  );
}

/** A goniometer: the physio's protractor, filled to the current knee angle. */
function Gonio({ value, max }: { value: number; max: number }) {
  const r = 34;
  const a = (Math.max(0, Math.min(max, value)) / Math.max(1, max)) * Math.PI;
  const x = 40 - r * Math.cos(a);
  const y = 40 - r * Math.sin(a);
  return (
    <svg viewBox="0 0 80 46" className="rp-gonio" aria-hidden="true">
      <path d="M6 40 A34 34 0 0 1 74 40" className="track" />
      <path d={`M6 40 A34 34 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)}`} className="fill" />
      <line x1="40" y1="40" x2={x.toFixed(2)} y2={y.toFixed(2)} className="needle" />
      <circle cx="40" cy="40" r="3" className="hub" />
    </svg>
  );
}
