"use client";

import Link from "next/link";
import { Box, FileDown } from "lucide-react";
import { useApi } from "@/lib/api/movement";
import { replayApi, type Recording } from "@/lib/api/replay";
import { recordingTitle, sourceLabel } from "./ReplayStudio";

/** Hardware tests with knee data, each with its replay and the report. */
export function RecordedTests({ patientId }: { patientId?: number | null }) {
  const list = useApi(() => replayApi.recordings(patientId ?? null), [patientId]);
  const items = list.data?.items ?? [];
  if (!items.length) return null;
  return (
    <section className="rt" aria-label="Recorded hardware tests">
      <header className="rt-head">
        <h2>Recorded tests</h2>
        <p>Every test recorded with the knee modules. Replay any of them in 3D.</p>
      </header>
      <ol className="rt-list">
        {items.slice(0, 12).map((r) => <Test key={r.id} r={r} />)}
      </ol>
    </section>
  );
}

function Test({ r }: { r: Recording }) {
  const L = r.legs.find((g) => g.leg === "LEFT");
  const R = r.legs.find((g) => g.leg === "RIGHT");
  const max = Math.max(L?.rom_deg_mean ?? 0, R?.rom_deg_mean ?? 0, 1);
  return (
    <li className="rt-item">
      <div className="rt-top">
        <span className="rt-title">{recordingTitle(r)}</span>
        <span className={`rt-src ${sourceLabel(r.mode) === "Real ESP32" ? "is-real" : ""}`}>{sourceLabel(r.mode)}</span>
      </div>
      <div className="rt-bars">
        {[L, R].map((g, i) => g && (
          <div key={g.leg} className={`rt-bar ${i ? "r" : "l"}`}>
            <span>{g.leg === "LEFT" ? "Left" : "Right"}</span>
            <i style={{ width: `${((g.rom_deg_mean ?? 0) / max) * 100}%` }} />
            <b>{g.rom_deg_mean == null ? "–" : `${Math.round(g.rom_deg_mean)}°`}</b>
          </div>
        ))}
      </div>
      <p className="rt-meta">
        Mean knee range per rep. {L ? `${L.repetitions ?? 0} left` : ""}{L && R ? ", " : ""}{R ? `${R.repetitions ?? 0} right` : ""} reps.
      </p>
      <div className="rt-actions">
        <Link href={`/workspace/live?rec=${r.id}`} className="button button-small"><Box size={14} aria-hidden="true" /> Replay in 3D</Link>
        <Link href="/workspace/reports" className="button button-small button-outline"><FileDown size={14} aria-hidden="true" /> Report</Link>
      </div>
    </li>
  );
}
