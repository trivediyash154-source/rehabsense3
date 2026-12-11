"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Dumbbell, Maximize2, Pause, Play, RotateCcw } from "lucide-react";
import { useTheme } from "@/components/ui/Providers";
import { sampleLeg, type Recording } from "@/lib/api/replay";
import { recordingTitle, sourceLabel, useRecordingMotion } from "./ReplayStudio";
import type { CameraView } from "./KneeScene";
import { BalanceRing, KneeGauge } from "@/components/viz/KneeGauge";
import { metricsFrom } from "@/lib/exercisePlan";
import { balanceWord } from "@/lib/balance";

const KneeScene = dynamic(() => import("./KneeScene"), { ssr: false, loading: () => <div className="kz-fallback" /> });

type Side = "LEFT" | "RIGHT";
const SPEEDS = [0.5, 1, 2] as const;

function fmtTime(s: number) {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}

/**
 * The overview's main view: one recorded test, both legs in 3D, with real
 * controls (play, pause, scrub, speed, camera) and a way to step through the
 * other tests. The numbers beside it follow the playhead.
 */
export function HeroPlayer({ items, index, onIndex }: { items: Recording[]; index: number; onIndex: (i: number) => void }) {
  const rec = items[index];
  const { theme } = useTheme();
  const { legs, state } = useRecordingMotion(rec);
  const time = useRef(0);
  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [view, setView] = useState<CameraView>("three-quarter");
  const duration = Math.max(legs.LEFT?.duration ?? 0, legs.RIGHT?.duration ?? 0);

  // A new test starts from the beginning.
  useEffect(() => {
    time.current = 0;
    setNow(0);
  }, [rec?.id]);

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
      if (ts - lastUi > 100) {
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

  if (!rec) return null;
  const op = rec.operated_leg;
  const metrics = metricsFrom(rec);
  const balance = balanceWord(metrics.lsi);
  const pct = duration > 0 ? (now / duration) * 100 : 0;

  return (
    <section className="hp" aria-label="Replay of a recorded test">
      <div className="hp-stage">
        <div className="hp-canvas">
          {state === "ready" ? (
            <KneeScene legs={legs} timeRef={time} operated={op} theme={theme === "light" ? "light" : "dark"} view={view} bloom={false} />
          ) : (
            <div className="kz-fallback">{state === "error" ? "This test has no knee data to replay." : "Loading the test…"}</div>
          )}
        </div>

        <div className="hp-top">
          <div className="hp-pick">
            <button type="button" onClick={() => onIndex(index + 1)} disabled={index >= items.length - 1} aria-label="Older test">
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <span>
              <strong>{index === 0 ? "Latest test" : `Test ${items.length - index} of ${items.length}`}</strong>
              <small>{recordingTitle(rec)}</small>
            </span>
            <button type="button" onClick={() => onIndex(index - 1)} disabled={index <= 0} aria-label="Newer test">
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="hp-views" role="group" aria-label="Camera angle">
            {(["side", "front", "three-quarter"] as CameraView[]).map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>
                {v === "three-quarter" ? "Angled" : v === "side" ? "Side" : "Front"}
              </button>
            ))}
          </div>
        </div>

        <div className="hp-transport">
          <button type="button" className="hp-play" onClick={() => setPlaying((p) => !p)} aria-label={playing ? "Pause" : "Play"}>
            {playing ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
          </button>
          <button type="button" className="hp-icon" onClick={() => seek(0)} aria-label="Back to the start">
            <RotateCcw size={15} aria-hidden="true" />
          </button>
          <div className="hp-scrub">
            <div className="hp-marks" aria-hidden="true">
              {(["LEFT", "RIGHT"] as Side[]).map((side) =>
                legs[side]?.reps.map((r, i) => (
                  <i key={`${side}${i}`} className={side === "LEFT" ? "l" : "r"} style={{ left: `${(r.t / Math.max(1, duration)) * 100}%` }} />
                )),
              )}
            </div>
            <input type="range" min={0} max={Math.max(0.1, duration)} step={0.05} value={now}
              onChange={(e) => seek(Number(e.target.value))} aria-label="Position in the test"
              style={{ "--pct": `${pct}%` } as React.CSSProperties} />
          </div>
          <span className="hp-time">{fmtTime(now)} / {fmtTime(duration)}</span>
          <button type="button" className="hp-speed" onClick={() => setSpeed((s) => SPEEDS[(SPEEDS.indexOf(s) + 1) % SPEEDS.length])}
            aria-label={`Playback speed ${speed} times`}>{speed}×</button>
        </div>
      </div>

      <aside className="hp-side">
        <p className="hp-kicker">{rec.patient_name ?? "Recorded test"}{op ? `, involved limb ${op.toLowerCase()}` : ""}</p>
        <div className="hp-gauges">
          {(["LEFT", "RIGHT"] as Side[]).map((side) => {
            const g = rec.legs.find((x) => x.leg === side);
            const m = legs[side];
            return (
              <KneeGauge key={side} side={side} operated={op === side}
                now={m ? sampleLeg(m, now).knee : null} peak={g?.peak_flexion_deg ?? null} />
            );
          })}
        </div>
        <BalanceRing lsi={metrics.lsi} word={balance.word} tone={balance.tone} />
        <div className="hp-actions">
          <Link href={`/workspace/live?rec=${rec.id}`} className="button">
            <Maximize2 size={15} aria-hidden="true" /> Full replay with charts
          </Link>
          <Link href={`/workspace/exercises?rec=${rec.id}`} className="button button-outline">
            <Dumbbell size={15} aria-hidden="true" /> Exercises for this test
          </Link>
        </div>
        <p className="hp-src">{sourceLabel(rec.mode)} data. Knee angles are research estimates, not clinical measurements.</p>
      </aside>
    </section>
  );
}
