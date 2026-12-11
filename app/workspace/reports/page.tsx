"use client";

import { useState } from "react";
import { Download, FileText, LoaderCircle, ShieldCheck, TrendingUp } from "lucide-react";
import { WorkspaceHeader, useWorkspace } from "@/components/workspace/WorkspaceShell";
import { MovementPassport } from "@/components/workspace/MovementPassport";
import { ComparisonReceipt } from "@/components/dashboard/ComparisonReceipt";
import { exerciseLabels } from "@/lib/demo-data";
import { useData } from "@/lib/api/DataProvider";
import { downloadFile } from "@/lib/api/download";
import { ReportsPanel } from "@/components/movement/ReportsPanel";
import { ResearchNote } from "@/components/movement/Provenance";
import { ReportCover } from "@/components/movement/ReportCover";
import { ReportReader } from "@/components/reports/ReportReader";

export default function ReportsPage() {
  const { hasMovement } = useData();
  return hasMovement ? <MovementReports /> : <KneeAngleReports />;
}

/** Hardware-v2 records: stored movement progress reports and their PDFs. */
function MovementReports() {
  const { patient, synthetic } = useData();
  return (
    <>
      <WorkspaceHeader
        eyebrow="Reports"
        title="Reports to share with the physio"
        lede="A PDF made from the recorded tests. Open it here, download it, or print it for the clinic."
      />
      <ResearchNote synthetic={synthetic} />
      {patient && <ReportCover patientId={patient.id} patientName={patient.name} />}
      {patient && <ReportReader patientId={patient.id} patientName={patient.name} />}
      <section className="rpx-what" aria-label="What a report contains">
        <div><FileText size={20} aria-hidden="true" /><strong>Left against right</strong><span>Every two-leg test in one table: reps, knee range, deepest bend and balance.</span></div>
        <div><TrendingUp size={20} aria-hidden="true" /><strong>Change over time</strong><span>Movement quality and asymmetry across the recorded period.</span></div>
        <div><ShieldCheck size={20} aria-hidden="true" /><strong>Honest about the data</strong><span>Each page says whether data came from a real ESP32 or a simulator.</span></div>
      </section>
      {patient && <ReportsPanel patientId={patient.id} patientName={patient.name} />}
      <h2 className="section-h">All stored reports</h2>
      <ReportsPanel />
    </>
  );
}

function KneeAngleReports() {
  const { sessions, mode, patient } = useData();
  const { session, setSession } = useWorkspace();
  const [receipt, setReceipt] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const recorded = mode === "live";

  async function exportCsv() {
    setExporting(true);
    setExportError(null);
    try {
      await downloadFile(
        `/sessions/${session.id}/report.csv`,
        `rehabsense-session-${session.id}.csv`,
      );
    } catch (error) {
      // Inline failure: an export that cannot be produced must not replace
      // the workspace with an error page.
      setExportError(error instanceof Error ? error.message : "Export failed.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <WorkspaceHeader
        eyebrow="Reports"
        title="Session receipt and movement passport"
        lede="The receipt records one session against its baseline. The passport records the whole period."
        stats={[
          { label: "Session records", value: String(sessions.length) },
          { label: "Selected", value: session.label, tone: "violet" },
        ]}
        actions={
          <button type="button" className="button button-small" onClick={() => setReceipt(true)}>
            <FileText size={14} aria-hidden="true" />
            Open recovery receipt
          </button>
        }
      />

      <section className="rp-picker">
        <span className="eyebrow">Receipt for session</span>
        <div className="rp-picker-row">
          {sessions.map((s) => (
            <button
              key={s.id}
              type="button"
              className={s.id === session.id ? "is-active" : ""}
              aria-pressed={s.id === session.id}
              onClick={() => setSession(s)}
            >
              <strong>{s.label}</strong>
              <small>{s.dayLabel} · {exerciseLabels[s.exercise]}</small>
              <span className="mono">{s.score}/100</span>
            </button>
          ))}
        </div>
        <div className="rp-actions">
          <button type="button" className="button button-outline button-small" onClick={() => setReceipt(true)}>
            Generate receipt for {session.label}
          </button>
          <button
            type="button"
            className="button button-outline button-small"
            onClick={() => void exportCsv()}
            disabled={!recorded || exporting}
            title={
              recorded
                ? "Download the recorded values for this session as CSV"
                : "Recorded sessions only — illustrative data is not exported"
            }
          >
            {exporting ? (
              <LoaderCircle className="spin" size={14} aria-hidden="true" />
            ) : (
              <Download size={14} aria-hidden="true" />
            )}
            {exporting ? "Preparing…" : "Download CSV"}
          </button>
        </div>
        {exportError && (
          <p className="fine-print rp-export-error" role="alert">
            {exportError}
          </p>
        )}
      </section>

      <MovementPassport />

      <ComparisonReceipt
        patientId={patient?.id ?? null}
        patientName={patient?.name ?? null}
        sessions={sessions}
        currentSessionId={session.id}
        open={receipt}
        onClose={() => setReceipt(false)}
      />
    </>
  );
}
