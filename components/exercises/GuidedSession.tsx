"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Box, Check, Pause, Play, SkipForward, Video, X } from "lucide-react";
import { useTheme } from "@/components/ui/Providers";
import { demoMotion, GOAL_LABEL, type Exercise } from "@/lib/exercisePlan";

const KneeScene = dynamic(() => import("@/components/replay/KneeScene"), { ssr: false, loading: () => <div className="kz-fallback" /> });

type Phase = "work" | "rest" | "done";
const REST_S = 30;

export const todayKey = (patientId: number | null | undefined) =>
  `rehabsense-today-${patientId ?? 0}-${new Date().toISOString().slice(0, 10)}`;

/**
 * A follow-along session: one exercise after another, set by set. The 3D
 * model moves at the exercise's pace and counts the reps with you; holds
 * count down; a rest timer runs between sets. Finished exercises are ticked
 * in today's checklist on the Focus page.
 */
export function GuidedSession({ items, operated, patientId, onClose }: {
  items: Exercise[];
  operated: "LEFT" | "RIGHT";
  patientId: number | null;
  onClose: () => void;
}) {
  const [idx, setIdx] = useState(0);
  const [set, setSet] = useState(1);
  const [phase, setPhase] = useState<Phase>("work");
  const [running, setRunning] = useState(true);
  const [t, setT] = useState(0);
  const [media, setMedia] = useState<"model" | "video">("model");
  const [done, setDone] = useState<string[]>([]);
  const clock = useRef(0);
  const modelTime = useRef(0);
  const ex = items[idx];
  const themeName = useThemeName();
  // The model's own clock: loops through one exercise cycle while working, rests straight.
  const cycle = useRef(0);
  useEffect(() => { cycle.current = phase === "work" && ex ? ex.period * 2 : 0; }, [phase, ex]);

  const workLength = ex ? (ex.hold ?? (ex.reps ?? 10) * ex.period) : 0;
  const length = phase === "rest" ? REST_S : workLength;

  const finishExercise = useCallback((id: string) => {
    setDone((d) => {
      const next = d.includes(id) ? d : [...d, id];
      try {
        const key = todayKey(patientId);
        const saved: string[] = JSON.parse(localStorage.getItem(key) ?? "[]");
        localStorage.setItem(key, JSON.stringify(Array.from(new Set([...saved, ...next]))));
      } catch {
        /* storage unavailable: the session still runs */
      }
      return next;
    });
  }, [patientId]);

  const advance = useCallback(() => {
    clock.current = 0;
    setT(0);
    if (!ex) return;
    if (phase === "work") {
      if (set < ex.sets) { setPhase("rest"); return; }
      finishExercise(ex.id);
      if (idx < items.length - 1) { setPhase("rest"); return; }
      setPhase("done");
      return;
    }
    if (phase === "rest") {
      // Rest after the last set of an exercise leads into the next exercise.
      if (set >= ex.sets) { setIdx((i) => i + 1); setSet(1); } else setSet((s) => s + 1);
      setPhase("work");
    }
  }, [ex, phase, set, idx, items.length, finishExercise]);

  // One clock for the whole session.
  useEffect(() => {
    if (!running || phase === "done") return;
    let raf = 0;
    let last = performance.now();
    let lastUi = 0;
    const tick = (ts: number) => {
      clock.current += (ts - last) / 1000;
      last = ts;
      modelTime.current = cycle.current > 0 ? clock.current % cycle.current : 0;
      if (ts - lastUi > 100) { lastUi = ts; setT(clock.current); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running, phase]);

  useEffect(() => { if (phase !== "done" && t >= length && length > 0) advance(); }, [t, length, phase, advance]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === " ") { e.preventDefault(); setRunning((r) => !r); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  const legs = useMemo(() => (ex ? demoMotion(ex, operated) : {}), [ex, operated]);

  if (phase === "done") {
    const sets = items.reduce((n, e) => n + (done.includes(e.id) ? e.sets : 0), 0);
    return (
      <Shell onClose={onClose} items={items} idx={items.length} done={done}>
        <div className="gs-done">
          <span className="gs-done-mark"><Check size={36} aria-hidden="true" /></span>
          <h2>Session complete</h2>
          <p>{done.length} exercise{done.length === 1 ? "" : "s"}, {sets} sets. They are ticked off in today&apos;s list on the Focus page.</p>
          <button type="button" className="button" onClick={onClose}>Close</button>
        </div>
      </Shell>
    );
  }
  if (!ex) return null;

  const remaining = Math.max(0, length - t);
  const pct = length > 0 ? Math.min(1, t / length) : 0;
  const rep = ex.reps ? Math.min(ex.reps, Math.floor(t / ex.period) + 1) : null;
  const next = set >= ex.sets ? items[idx + 1] : null;
  const R = 74;
  const C = 2 * Math.PI * R;

  return (
    <Shell onClose={onClose} items={items} idx={idx} done={done}>
      <div className="gs-body">
        <div className="gs-media">
          <div className="gs-media-tabs" role="tablist" aria-label="Show">
            <button type="button" role="tab" aria-selected={media === "model"} onClick={() => setMedia("model")}>
              <Box size={14} aria-hidden="true" /> Follow the model
            </button>
            <button type="button" role="tab" aria-selected={media === "video"} onClick={() => setMedia("video")}>
              <Video size={14} aria-hidden="true" /> Physio video
            </button>
          </div>
          <div className="gs-stage">
            {media === "model" ? (
              <KneeScene key={ex.id} legs={legs} timeRef={modelTime} operated={operated} theme={themeName}
                view="three-quarter" bloom={false} labels={false} />
            ) : (
              <iframe key={ex.id} className="ex-frame" title={`${ex.name}, exercise video`}
                src={`https://www.youtube-nocookie.com/embed/${ex.video}?autoplay=1&mute=1&rel=0&modestbranding=1`}
                allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
            )}
            {phase === "rest" && (
              <div className="gs-rest-veil">
                <strong>Rest</strong>
                <span>{next ? `Next: ${next.name}` : `Next: set ${set + 1} of ${ex.sets}`}</span>
              </div>
            )}
          </div>
        </div>

        <aside className="gs-side">
          <span className={`ns-goal g-${ex.goal}`}>{GOAL_LABEL[ex.goal]}</span>
          <h2>{ex.name}</h2>
          <p className="gs-set">Set {set} of {ex.sets}</p>

          <div className={`gs-ring ${phase}`}>
            <svg viewBox="0 0 180 180" aria-hidden="true">
              <circle cx="90" cy="90" r={R} className="gs-ring-track" />
              <circle cx="90" cy="90" r={R} className="gs-ring-fill" strokeDasharray={`${pct * C} ${C}`} transform="rotate(-90 90 90)" />
            </svg>
            <div className="gs-ring-copy" aria-live="polite">
              {phase === "rest" ? (
                <><strong>{Math.ceil(remaining)}</strong><span>seconds rest</span></>
              ) : rep != null ? (
                <><strong>{rep}<small>/{ex.reps}</small></strong><span>rep</span></>
              ) : (
                <><strong>{Math.ceil(remaining)}</strong><span>seconds hold</span></>
              )}
            </div>
          </div>

          <p className="gs-cue">
            {phase === "rest" ? "Shake the leg out and breathe." : ex.reps ? "Move with the model, one rep each time it bends." : "Hold the position and stay relaxed."}
          </p>

          <div className="gs-controls">
            <button type="button" className="gs-play" onClick={() => setRunning((r) => !r)} aria-label={running ? "Pause" : "Resume"}>
              {running ? <Pause size={22} aria-hidden="true" /> : <Play size={22} aria-hidden="true" />}
            </button>
            <button type="button" className="button button-outline" onClick={advance}>
              <SkipForward size={15} aria-hidden="true" /> {phase === "rest" ? "Skip rest" : "Finish set"}
            </button>
          </div>

          <ol className="gs-how">{ex.how.map((h) => <li key={h}>{h}</li>)}</ol>
        </aside>
      </div>
    </Shell>
  );
}

function useThemeName(): "light" | "dark" {
  const { theme } = useTheme();
  return theme === "light" ? "light" : "dark";
}

function Shell({ children, onClose, items, idx, done }: {
  children: React.ReactNode; onClose: () => void; items: Exercise[]; idx: number; done: string[];
}) {
  return (
    <div className="gs" role="dialog" aria-modal="true" aria-label="Guided exercise session">
      <div className="gs-panel">
        <header className="gs-head">
          <strong>Guided session</strong>
          <ol className="gs-steps" aria-label="Exercises in this session">
            {items.map((e, i) => (
              <li key={e.id} className={done.includes(e.id) ? "is-done" : i === idx ? "is-now" : ""} title={e.name}>
                <i />
                <span>{e.name}</span>
              </li>
            ))}
          </ol>
          <button type="button" className="gs-close" onClick={onClose} aria-label="Close the session">
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}
