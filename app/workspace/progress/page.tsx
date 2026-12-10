"use client";

import { useState } from "react";
import { WorkspaceHeader, useWorkspace } from "@/components/workspace/WorkspaceShell";
import { RecoveryJourney } from "@/components/workspace/RecoveryJourney";
import { ConsistencyGrid } from "@/components/workspace/ConsistencyGrid";
import { MovementFingerprint } from "@/components/workspace/MovementFingerprint";
import { TimeMachine } from "@/components/dashboard/TimeMachine";
import { BilateralMirror } from "@/components/dashboard/BilateralMirror";
import { whatChanged } from "@/lib/demo-data";
import { useData } from "@/lib/api/DataProvider";
import { NO_VALUE, allPresent } from "@/lib/format";
import { PatientMovementView } from "@/components/movement/PatientMovementView";
import { TestProgress } from "@/components/progress/TestProgress";
import { Loading } from "@/components/movement/Bits";
import { useApi } from "@/lib/api/movement";
import { replayApi } from "@/lib/api/replay";

export default function ProgressPage() {
  const { hasMovement, patient } = useData();
  const list = useApi(() => replayApi.recordings(null), []);
  const own = (list.data?.items ?? []).filter((r) => !patient || r.patient_id === patient.id);
  if (list.loading && !list.data) return <Loading what="the recorded tests" page />;
  // Recorded knee tests first: how each leg and the balance between them changed.
  if (own.length) {
    return (
      <>
        <TestProgress items={own} />
        {hasMovement && patient ? <PatientMovementView patientId={patient.id} variant="progress" embedded /> : null}
      </>
    );
  }
  // Hardware-v2 records: movement quality, asymmetry and activity over time.
  if (hasMovement && patient) return <PatientMovementView patientId={patient.id} variant="progress" />;
  return <KneeAngleProgress />;
}

function KneeAngleProgress() {
  const { sessions } = useData();
  const baseline = sessions[0];
  const { session, setSession } = useWorkspace();
  const [scrub, setScrub] = useState(sessions.indexOf(session));
  const changed = whatChanged(baseline, session);

  return (
    <>
      <WorkspaceHeader
        eyebrow="Progress"
        title="How recovery has moved"
        lede="Move through the recorded period and every view below follows: the traces, the signature, the comparison and the numbers."
        stats={[
          { label: "Period", value: `${sessions.length} sessions` },
          { label: "Baseline", value: `${baseline.score}/100`, tone: "violet" },
          { label: "Current", value: `${session.score}/100`, tone: "teal" },
          {
            label: "Change",
            // Only a comparison when both ends were actually scored.
            value: allPresent(session.score, baseline?.score)
              ? `${session.score! - baseline.score! >= 0 ? "+" : ""}${session.score! - baseline.score!}`
              : NO_VALUE,
            tone: "amber",
          },
        ]}
      />

      <RecoveryJourney
        session={session}
        onSelect={(s) => {
          setSession(s);
          setScrub(sessions.indexOf(s));
        }}
      />

      <TimeMachine
        index={scrub}
        onIndex={setScrub}
        onSettle={setSession}
      />

      <div className="pg-split">
        <section className="pg-signature">
          <span className="eyebrow">Signature vs baseline</span>
          <MovementFingerprint session={session} compare={baseline} size={320} />
        </section>
        <section className="pg-changed">
          <span className="eyebrow">What changed</span>
          <ul>
            {changed.map((l) => <li key={l}>{l}</li>)}
          </ul>
          <span className="fine-print">Compared with {baseline.label} ({baseline.dayLabel}).</span>
        </section>
      </div>

      <BilateralMirror current={session} />
      <ConsistencyGrid onSelect={setSession} />
    </>
  );
}
