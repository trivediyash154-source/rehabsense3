"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { WorkspaceHeader } from "@/components/workspace/WorkspaceShell";
import { RecordedTests } from "@/components/replay/RecordedTests";
import { movementApi, useApi } from "@/lib/api/movement";
import { clock, dateTime, exerciseLabel, num } from "@/lib/movement-format";
import { Play } from "lucide-react";
import { replayApi } from "@/lib/api/replay";
import { Failure, Loading, Panel } from "./Bits";
import { PROVENANCE_BADGE, ProvenanceBadge, ResearchNote } from "./Provenance";

/** Every completed hardware-v2 session the account may see. */
export function MovementSessions() {
  const router = useRouter();
  const { data, error, loading, reload } = useApi(() => movementApi.sessions(), []);
  const [record, setRecord] = useState("all");
  const [exercise, setExercise] = useState("all");
  const [source, setSource] = useState("all");

  const recs = useApi(() => replayApi.recordings(null), []);
  // Session id -> the recorded test it belongs to, for the 3D replay link.
  const recOf = useMemo(() => {
    const m = new Map<number, number>();
    (recs.data?.items ?? []).forEach((r) => r.legs.forEach((g) => m.set(g.session_id, r.id)));
    return m;
  }, [recs.data]);
  const rows = useMemo(() => data?.items ?? [], [data]);
  const records = useMemo(
    () => Array.from(new Map(rows.map((r) => [String(r.patient_id), r.patient_name ?? `Record ${r.patient_id}`])).entries()),
    [rows],
  );
  const exercises = useMemo(() => Array.from(new Set(rows.map((r) => r.exercise_type))), [rows]);
  const sources = useMemo(() => Array.from(new Set(rows.map((r) => r.provenance))), [rows]);
  const shown = rows.filter((r) =>
    (record === "all" || String(r.patient_id) === record) &&
    (exercise === "all" || r.exercise_type === exercise) &&
    (source === "all" || r.provenance === source));

  if (loading && !data) return <Loading what="sessions" page />;
  if (error || !data) return <Failure error={error ?? "No data."} retry={reload} />;
  const synthetic = rows.some((r) => r.provenance === "SYNTHETIC_DEMONSTRATION");

  return (
    <>
      <WorkspaceHeader
        eyebrow="Sessions"
        title="Every session"
        lede="Replay a test in 3D, or open a session for its full analysis: trace, repetitions and model output."
        stats={[
          { label: "Sessions", value: String(rows.length) },
          { label: "Shown", value: String(shown.length), tone: "violet" },
          { label: "Records", value: String(records.length), tone: "teal" },
        ]}
      />
      <ResearchNote synthetic={synthetic} />
      <RecordedTests />
      <Panel
        eyebrow="Filter"
        title={`${shown.length} session${shown.length === 1 ? "" : "s"}`}
        actions={
          <div className="mv-filters">
            <label>
              <span className="mono">Record</span>
              <select value={record} onChange={(e) => setRecord(e.target.value)}>
                <option value="all">All records</option>
                {records.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </label>
            <label>
              <span className="mono">Exercise</span>
              <select value={exercise} onChange={(e) => setExercise(e.target.value)}>
                <option value="all">All</option>
                {exercises.map((x) => <option key={x} value={x}>{exerciseLabel(x)}</option>)}
              </select>
            </label>
            <label>
              <span className="mono">Source</span>
              <select value={source} onChange={(e) => setSource(e.target.value)}>
                <option value="all">All</option>
                {sources.map((x) => <option key={x} value={x}>{PROVENANCE_BADGE[x]?.label ?? x}</option>)}
              </select>
            </label>
          </div>
        }
      >
        <div className="mv-table-wrap">
          <table className="mv-table">
            <thead>
              <tr>
                <th>Date</th><th>Record</th><th>Exercise</th><th className="num">Duration</th>
                <th className="num">Reps L / R</th><th className="num">Range L / R</th><th className="num">MQI</th>
                <th>Source</th><th aria-label="Replay" />
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className="is-link" onClick={() => router.push(`/workspace/sessions/${r.id}`)}>
                  <td><Link href={`/workspace/sessions/${r.id}`}>{dateTime(r.started_at)}</Link></td>
                  <td>{r.patient_name}</td>
                  <td>{exerciseLabel(r.exercise_type)}</td>
                  <td className="num">{clock(r.duration_s)}</td>
                  <td className="num">{r.reps_left ?? "—"} / {r.reps_right ?? "—"}</td>
                  <td className="num">{num(r.rom_left_deg, 0, "°")} / {num(r.rom_right_deg, 0, "°")}</td>
                  <td className="num">{num(r.mqi)}</td>
                  <td><ProvenanceBadge value={r.provenance} compact /></td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <Link className="sx-replay" href={recOf.get(r.id) != null ? `/workspace/live?rec=${recOf.get(r.id)}` : `/workspace/live?mode=replay&session=${r.id}`}>
                      <Play size={12} aria-hidden="true" /> {recOf.get(r.id) != null ? "3D replay" : "Replay"}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="fine-print mv-gap">
          Range is the mean tilt range per repetition from each sensor (an estimate, not a clinical joint angle).
          Activity, asymmetry and the model used are on each session&apos;s own page.
        </p>
      </Panel>
    </>
  );
}
