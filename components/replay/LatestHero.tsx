"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useRef } from "react";
import { useTheme } from "@/components/ui/Providers";
import { useApi } from "@/lib/api/movement";
import { useData } from "@/lib/api/DataProvider";
import { replayApi } from "@/lib/api/replay";
import { recordingTitle, sourceLabel, useRecordingMotion } from "./ReplayStudio";

const KneeScene = dynamic(() => import("./KneeScene"), { ssr: false, loading: () => <div className="kz-fallback" /> });

/**
 * The first thing on the overview: the latest recorded test, both legs
 * bending in 3D on a loop, and its numbers as the headline. Renders nothing
 * until there is a recording with knee data.
 */
export function LatestHero() {
  const { patient } = useData();
  const { theme } = useTheme();
  const list = useApi(() => replayApi.recordings(null), []);
  const rec = useMemo(() => {
    const items = list.data?.items ?? [];
    return (patient && items.find((r) => r.patient_id === patient.id)) || items[0] || null;
  }, [list.data, patient]);
  const { legs, state } = useRecordingMotion(rec);
  const time = useRef(0);
  const duration = Math.max(legs.LEFT?.duration ?? 0, legs.RIGHT?.duration ?? 0);

  useEffect(() => {
    if (state !== "ready" || duration <= 0) return;
    let raf = 0;
    let last = performance.now();
    const tick = (ts: number) => {
      time.current = (time.current + (ts - last) / 1000) % duration;
      last = ts;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [state, duration]);

  if (!rec) return null;
  const L = rec.legs.find((g) => g.leg === "LEFT");
  const R = rec.legs.find((g) => g.leg === "RIGHT");
  const deg = (v: number | null | undefined) => (v == null ? "–" : `${Math.round(v)}°`);
  const op = rec.operated_leg;
  const opLeg = op === "LEFT" ? L : op === "RIGHT" ? R : null;
  const other = op === "LEFT" ? R : op === "RIGHT" ? L : null;
  const lsi = opLeg?.rom_deg_mean && other?.rom_deg_mean ? Math.round((opLeg.rom_deg_mean / other.rom_deg_mean) * 100) : null;

  return (
    <section className="kh" aria-label="Latest recorded test">
      <div className="kh-copy">
        <p className="kh-kicker">Latest test, {recordingTitle(rec)}</p>
        <h2 className="kh-title">
          {L && <span className="kh-l"><small>Left knee</small>{deg(L.peak_flexion_deg)}</span>}
          {R && <span className="kh-r"><small>Right knee</small>{deg(R.peak_flexion_deg)}</span>}
        </h2>
        <p className="kh-lede">
          Deepest bend of each knee in this test{rec.patient_name ? ` (${rec.patient_name})` : ""}.
          {lsi != null && ` The operated ${op?.toLowerCase()} leg moved through ${lsi}% of the other leg's range.`}
        </p>
        <div className="kh-actions">
          <Link href="/workspace/live" className="button">Replay in 3D</Link>
          <Link href="/workspace/reports" className="button button-outline">Open the report</Link>
        </div>
        <p className="kh-src">{sourceLabel(rec.mode)} data. Knee angles are research estimates, not clinical measurements.</p>
      </div>
      <div className="kh-stage">
        {state === "ready" && (
          <KneeScene legs={legs} timeRef={time} operated={op} theme={theme === "light" ? "light" : "dark"}
            view="three-quarter" autoRotate bloom={false} />
        )}
      </div>
    </section>
  );
}
