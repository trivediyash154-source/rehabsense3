"use client";

import { Check } from "lucide-react";
import { Prov } from "@/components/ui/Prov";

const STAGES = [
  { key: "bend", title: "Mobility", hint: "Bend under 90°" },
  { key: "strength", title: "Symmetry", hint: "Range under 80% of the other limb" },
  { key: "control", title: "Strength and control", hint: "Under 90% or under 120°" },
  { key: "advanced", title: "Near-symmetric", hint: "90% or more, 120° or more" },
  { key: "sport", title: "Return to activity", hint: "Clinician's decision, not computed" },
];

/** Where this test sits on a simple, rule-based progression (illustrative, not a clinical protocol). */
export function StageTrack({ stage }: { stage: string }) {
  const at = Math.max(0, STAGES.findIndex((s) => s.key === stage));
  return (
    <section className="st-track" aria-label="Where this test sits on the rehab path">
      <header>
        <h3>Progression, by simple rules <Prov k="estimate" label="Rule-based" /></h3>
        <p>Thresholds on the involved knee&apos;s deepest bend and the limb symmetry index place this test on a coarse progression. It is a reading aid, not a clinical staging.</p>
      </header>
      <ol style={{ "--at": at } as React.CSSProperties}>
        {STAGES.map((s, i) => (
          <li key={s.key} className={i < at ? "is-done" : i === at ? "is-now" : ""} aria-current={i === at ? "step" : undefined}>
            <span className="st-dot">{i < at ? <Check size={14} aria-hidden="true" /> : i + 1}</span>
            <strong>{s.title}</strong>
            <small>{i === at ? "This test" : s.hint}</small>
          </li>
        ))}
      </ol>
    </section>
  );
}
