"use client";

import Link from "next/link";
import { ChevronDown, Cpu, FileText, Play, Server, Activity, Waves } from "lucide-react";
import { movementApi, useApi } from "@/lib/api/movement";
import { compact } from "@/lib/movement-format";

const STEPS = [
  { icon: Waves, title: "Sensors", text: "Two motion sensors and a heel pad, read 100 times a second." },
  { icon: Cpu, title: "ESP32 board", text: "Timestamps every reading and sends it by USB or Wi-Fi." },
  { icon: Server, title: "Server checks", text: "Drops broken packets, calibrates the standing pose." },
  { icon: Activity, title: "Knee angle and reps", text: "Works out the knee bend, counts bends, compares legs." },
  { icon: FileText, title: "3D replay and report", text: "Saved test, replayed in 3D and written into the PDF." },
];

/**
 * The same path the sensors use, run without them: what the stored
 * simulator and synthetic data went through, and a way to replay it.
 * Simulated data never counts as evidence that the hardware works.
 */
export function SyntheticPipelinePanel() {
  const { data } = useApi(movementApi.research, []);
  const byProv = data?.dataset.sessions_by_provenance ?? {};
  const simulated = (byProv.SIMULATED ?? 0) + (byProv.SYNTHETIC_DEMONSTRATION ?? 0) + (byProv.PUBLIC_DATASET_REPLAY ?? 0);
  const real = data?.dataset.physical_sessions ?? 0;
  return (
    <details className="dp">
      <summary>
        <span>
          <strong>Try it without the sensors</strong>
          <small>How a reading travels from the leg to the report, and a simulated board to test with.</small>
        </span>
        <ChevronDown size={18} aria-hidden="true" />
      </summary>
      <ol className="dp-flow">
        {STEPS.map(({ icon: Icon, title, text }, i) => (
          <li key={title} style={{ "--i": i } as React.CSSProperties}>
            <span className="dp-node"><Icon size={20} aria-hidden="true" /></span>
            <strong>{title}</strong>
            <span>{text}</span>
          </li>
        ))}
      </ol>
      <dl className="dp-facts">
        <div><dt>Simulated or synthetic sessions</dt><dd>{data ? simulated : "…"}</dd></div>
        <div><dt>Real ESP32 sessions</dt><dd>{data ? real : "…"}</dd></div>
        <div><dt>Readings stored</dt><dd>{data ? compact(data.dataset.samples) : "…"}</dd></div>
        <div><dt>Model windows run</dt><dd>{data ? compact(data.model.total) : "…"}</dd></div>
      </dl>
      <div className="dp-actions">
        <p>
          To test without boards, press <strong>Start simulated device</strong> above: a simulated board streams a
          knee bending through the same steps. Simulated data is always labelled and never counts as proof
          that the real hardware works.
        </p>
        <Link className="button button-outline" href="/workspace/live?mode=replay">
          <Play size={14} aria-hidden="true" /> Replay a stored session
        </Link>
      </div>
    </details>
  );
}
