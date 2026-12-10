"use client";

import { Check } from "lucide-react";

const STAGES = [
  { key: "bend", title: "Bend back", hint: "Knee bends past 90°" },
  { key: "strength", title: "Even out", hint: "Operated leg reaches 80% of the other" },
  { key: "control", title: "Strength and control", hint: "90% balance, 120° bend" },
  { key: "advanced", title: "Nearly even", hint: "Harder work with the physio" },
  { key: "sport", title: "Back to sport", hint: "After strength and hop tests" },
];

/** Where this test puts the knee on the usual ACL rehab path. */
export function StageTrack({ stage }: { stage: string }) {
  const at = Math.max(0, STAGES.findIndex((s) => s.key === stage));
  return (
    <section className="st-track" aria-label="Where this test sits on the rehab path">
      <header>
        <h3>Rehab path</h3>
        <p>Where this test puts the knee. Each step is reached from the recorded numbers; the last one is the physio&apos;s decision.</p>
      </header>
      <ol style={{ "--at": at } as React.CSSProperties}>
        {STAGES.map((s, i) => (
          <li key={s.key} className={i < at ? "is-done" : i === at ? "is-now" : ""} aria-current={i === at ? "step" : undefined}>
            <span className="st-dot">{i < at ? <Check size={14} aria-hidden="true" /> : i + 1}</span>
            <strong>{s.title}</strong>
            <small>{i === at ? "You are here" : s.hint}</small>
          </li>
        ))}
      </ol>
    </section>
  );
}
