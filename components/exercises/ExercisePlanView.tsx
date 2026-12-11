"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Ban, Box, Check, ExternalLink, Play, Video } from "lucide-react";
import { WorkspaceHeader } from "@/components/workspace/WorkspaceShell";
import { useTheme } from "@/components/ui/Providers";
import { useApi } from "@/lib/api/movement";
import { useData } from "@/lib/api/DataProvider";
import { pickPatientRecordings, replayApi, type Recording } from "@/lib/api/replay";
import { recordingTitle, useRecordingMotion } from "@/components/replay/ReplayStudio";
import { balanceWord } from "@/lib/balance";
import { StageTrack } from "@/components/viz/StageTrack";
import { GuidedSession } from "./GuidedSession";
import { demoMotion, GOAL_LABEL, LIBRARY, metricsFrom, planFrom, type Exercise } from "@/lib/exercisePlan";

const KneeScene = dynamic(() => import("@/components/replay/KneeScene"), { ssr: false, loading: () => <div className="kz-fallback" /> });

/**
 * Exercises picked from a recorded test: what to do (with a physio video and
 * the knee range on the 3D model), what to skip for now, and the full library.
 */
export function ExercisePlanView() {
  const { patient } = useData();
  const params = useSearchParams();
  const list = useApi(() => replayApi.recordings(null), []);
  const items = pickPatientRecordings(list.data?.items ?? [], patient?.id);
  const [chosen, setChosen] = useState<number | null>(Number(params.get("rec")) || null);
  const rec = items.find((r) => r.id === chosen) ?? items[0] ?? null;

  return (
    <>
      <WorkspaceHeader
        eyebrow="Exercises"
        title="What to do, and what to skip"
        lede="Picked from a recorded test. Every exercise has a short physiotherapist video and the knee range shown on the 3D model."
      />
      {list.loading && !list.data ? (
        <p className="ex-empty">Loading the recorded tests…</p>
      ) : rec ? (
        <Planned key={rec.id} rec={rec} items={items} onPick={setChosen} startGuided={params.get("guided") === "1"} patientId={patient?.id ?? null} />
      ) : (
        <>
          <p className="ex-empty">
            No recorded test yet, so there are no suggestions. Record one on the{" "}
            <Link href="/workspace/hardware">Hardware page</Link>. Meanwhile, the whole library is below.
          </p>
          <Library operated="LEFT" />
        </>
      )}
    </>
  );
}

function Planned({ rec, items, onPick, startGuided, patientId }: {
  rec: Recording; items: Recording[]; onPick: (id: number) => void; startGuided: boolean; patientId: number | null;
}) {
  const [guided, setGuided] = useState(startGuided);
  useEffect(() => {
    if (!guided) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [guided]);
  const { legs } = useRecordingMotion(rec);
  const plan = useMemo(() => planFrom(metricsFrom(rec, legs)), [rec, legs]);
  const m = plan.metrics;
  const [selected, setSelected] = useState<string>(plan.doList[0]?.exercise.id ?? LIBRARY[0].id);
  const ex = LIBRARY.find((e) => e.id === selected) ?? LIBRARY[0];
  const b = balanceWord(m.lsi);
  const side = m.operated === "LEFT" ? "Left" : "Right";
  const detailRef = useRef<HTMLDivElement>(null);

  const show = (id: string, always = false) => {
    setSelected(id);
    if (typeof window !== "undefined" && (always || window.innerWidth < 1100)) {
      detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  return (
    <div className="ex">
      <section className="ex-test">
        <label className="ex-pick">
          <span>Based on the test</span>
          <select value={rec.id} onChange={(e) => onPick(Number(e.target.value))}>
            {items.map((r) => (
              <option key={r.id} value={r.id}>{recordingTitle(r)}{r.patient_name ? `, ${r.patient_name}` : ""}</option>
            ))}
          </select>
        </label>
        <dl className="ex-facts">
          <div><dt>{side} knee, deepest bend{m.operatedKnown ? "" : " (assumed: the leg that bent less)"}</dt><dd>{m.opPeak != null ? `${Math.round(m.opPeak)}°` : "–"}</dd></div>
          <div><dt>Short of straight</dt><dd>{m.extensionLag != null ? `${m.extensionLag}°` : "–"}</dd></div>
          <div className={`tone-${b.tone}`}><dt>Balance with the other leg</dt><dd>{m.lsi != null ? `${m.lsi}%` : "–"} <span>{b.word}</span></dd></div>
        </dl>
        <div className="ex-stage">
          <strong>{plan.stage.title}</strong>
          <p>{plan.stage.summary}</p>
        </div>
      </section>

      <StageTrack stage={plan.stage.key} />

      <div className="ex-main">
        <div className="ex-lists">
          <section className="ex-do">
            <div className="ex-do-head">
              <h2><Check size={18} aria-hidden="true" /> Do these</h2>
              <button type="button" className="button" onClick={() => setGuided(true)}>
                <Play size={15} aria-hidden="true" /> Start guided session
              </button>
            </div>
            <ol>
              {plan.doList.map(({ exercise, why }) => (
                <li key={exercise.id}>
                  <button type="button" className={exercise.id === selected ? "is-on" : ""} onClick={() => show(exercise.id)}>
                    <span className={`ns-goal g-${exercise.goal}`}>{GOAL_LABEL[exercise.goal]}</span>
                    <span className="ex-item">
                      <strong>{exercise.name}</strong>
                      <span>{why}</span>
                      <small>{exercise.dose}</small>
                    </span>
                    <Play size={16} aria-hidden="true" className="ex-item-play" />
                  </button>
                </li>
              ))}
            </ol>
          </section>

          <section className="ex-avoid">
            <h2><Ban size={18} aria-hidden="true" /> Skip for now</h2>
            <ul>
              {plan.avoid.map((a) => (
                <li key={a.name}>
                  <strong>{a.name}</strong>
                  <span>{a.why}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <div className="ex-detail" ref={detailRef}>
          <Detail ex={ex} operated={m.operated} />
        </div>
      </div>

      <Library operated={m.operated} selected={selected} onPick={(id) => show(id, true)} />
      {guided && (
        <GuidedSession items={plan.doList.map((d) => d.exercise)} operated={m.operated} patientId={patientId} onClose={() => setGuided(false)} />
      )}
      <p className="ex-foot">
        These suggestions come from the recorded numbers with simple rules. They are not medical advice:
        your physiotherapist decides what you do. Videos play from YouTube and belong to their creators;
        nothing is copied or stored on this site.
      </p>
    </div>
  );
}

function Detail({ ex, operated }: { ex: Exercise; operated: "LEFT" | "RIGHT" }) {
  const [tab, setTab] = useState<"video" | "model">("video");
  return (
    <article className="ex-card">
      <header>
        <span className={`ns-goal g-${ex.goal}`}>{GOAL_LABEL[ex.goal]}</span>
        <h3>{ex.name}</h3>
        <div className="ex-tabs" role="tablist" aria-label="Show">
          <button type="button" role="tab" aria-selected={tab === "video"} onClick={() => setTab("video")}>
            <Video size={14} aria-hidden="true" /> Video
          </button>
          <button type="button" role="tab" aria-selected={tab === "model"} onClick={() => setTab("model")}>
            <Box size={14} aria-hidden="true" /> Knee range in 3D
          </button>
        </div>
      </header>
      <div className="ex-media">
        {tab === "video" ? <VideoPlayer key={ex.id} ex={ex} /> : <ModelDemo key={ex.id} ex={ex} operated={operated} />}
      </div>
      <div className="ex-how">
        <h4>How to do it</h4>
        <ol>{ex.how.map((h) => <li key={h}>{h}</li>)}</ol>
        <p className="ex-dose"><strong>Usual dose:</strong> {ex.dose}</p>
        <p className="ex-credit">
          Video: {ex.source}.{" "}
          <a href={`https://www.youtube.com/watch?v=${ex.video}`} target="_blank" rel="noreferrer">
            Watch on YouTube <ExternalLink size={12} aria-hidden="true" />
          </a>
        </p>
      </div>
    </article>
  );
}

/** A missing thumbnail (offline) leaves the plain tile instead of a broken image. */
function hideImg(e: React.SyntheticEvent<HTMLImageElement>) {
  e.currentTarget.style.visibility = "hidden";
}

/** Loads YouTube only when asked: a still first, the privacy-enhanced player on click. */
function VideoPlayer({ ex }: { ex: Exercise }) {
  const [on, setOn] = useState(false);
  if (on) {
    return (
      <iframe
        className="ex-frame"
        src={`https://www.youtube-nocookie.com/embed/${ex.video}?autoplay=1&rel=0&modestbranding=1`}
        title={`${ex.name}, exercise video`}
        allow="autoplay; encrypted-media; picture-in-picture"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    );
  }
  return (
    <button type="button" className="ex-poster" onClick={() => setOn(true)} aria-label={`Play the ${ex.name} video`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`https://i.ytimg.com/vi/${ex.video}/hqdefault.jpg`} alt="" loading="lazy" onError={hideImg} />
      <span className="ex-poster-play"><Play size={26} aria-hidden="true" /></span>
      <span className="ex-poster-label">Play video</span>
    </button>
  );
}

function ModelDemo({ ex, operated }: { ex: Exercise; operated: "LEFT" | "RIGHT" }) {
  const { theme } = useTheme();
  const legs = useMemo(() => demoMotion(ex, operated), [ex, operated]);
  const time = useRef(0);
  const duration = legs.LEFT?.duration ?? 6;
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const tick = (ts: number) => {
      time.current = (time.current + (ts - last) / 1000) % duration;
      last = ts;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [duration]);
  return (
    <div className="ex-model">
      <KneeScene legs={legs} timeRef={time} operated={operated} theme={theme === "light" ? "light" : "dark"} view="three-quarter" bloom={false} />
      <p className="ex-model-note">
        Knee moves between {ex.range[0]}° and {ex.range[1]}°{ex.legs === "both" ? " on both legs" : `, ${operated.toLowerCase()} leg`}.
        The model stands; the body position is in the video.
      </p>
    </div>
  );
}

function Library({ operated, selected, onPick }: { operated: "LEFT" | "RIGHT"; selected?: string; onPick?: (id: string) => void }) {
  const [own, setOwn] = useState<string | null>(null);
  const pick = onPick ?? setOwn;
  const active = selected ?? own;
  const ex = LIBRARY.find((e) => e.id === active);
  const goals: Exercise["goal"][] = ["bend", "straighten", "strength", "balance"];
  return (
    <section className="ex-lib">
      <header>
        <h2>All exercises</h2>
        <p>{LIBRARY.length} common knee rehab exercises, grouped by what they work on. Pick one to see its video.</p>
      </header>
      <div className="ex-lib-groups">
        {goals.map((g) => (
          <div key={g} className="ex-lib-group">
            <h3><span className={`ns-goal g-${g}`}>{GOAL_LABEL[g]}</span></h3>
            <ul>
              {LIBRARY.filter((e) => e.goal === g).map((e) => (
                <li key={e.id}>
                  <button type="button" className={e.id === active ? "is-on" : ""} onClick={() => pick(e.id)}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`https://i.ytimg.com/vi/${e.video}/mqdefault.jpg`} alt="" loading="lazy" onError={hideImg} />
                    <span>{e.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {!onPick && ex && <div className="ex-detail"><Detail ex={ex} operated={operated} /></div>}
    </section>
  );
}
