"use client";

import { useState } from "react";
import { Download, ExternalLink, LoaderCircle } from "lucide-react";
import { downloadFile } from "@/lib/api/download";
import { movementApi, openPdf, useApi } from "@/lib/api/movement";
import { replayApi } from "@/lib/api/replay";
import { metricsFrom } from "@/lib/exercisePlan";
import { balanceWord } from "@/lib/balance";
import { dateTime } from "@/lib/movement-format";

/**
 * The latest report for this patient, shown as a page: what is in it at a
 * glance (the last few two-leg tests), with open and download.
 */
export function ReportCover({ patientId, patientName }: { patientId: number; patientName: string }) {
  const reports = useApi(() => movementApi.reports(patientId), [patientId]);
  const recs = useApi(() => replayApi.recordings(patientId), [patientId]);
  const [busy, setBusy] = useState<"open" | "save" | null>(null);
  const [fail, setFail] = useState<string | null>(null);
  const latest = (reports.data?.items ?? []).find((r) => r.kind === "MOVEMENT_PROGRESS" && r.pdf) ?? null;
  const tests = (recs.data?.items ?? []).filter((r) => r.kind === "PAIR").slice(0, 4);
  if (!latest && !tests.length) return null;
  // The range trend the PDF charts, oldest test first, from the real tests.
  const all = (recs.data?.items ?? []).filter((r) => r.kind === "PAIR").slice(0, 12).reverse();
  const line = (side: "LEFT" | "RIGHT") => {
    const v = all.map((r) => r.legs.find((g) => g.leg === side)?.rom_deg_mean ?? null);
    if (v.filter((x) => x != null).length < 2) return null;
    return v.map((x, i) => `${(i / Math.max(1, v.length - 1)) * 100},${32 - (Math.min(140, x ?? 0) / 140) * 30}`).join(" ");
  };
  const trend = { L: line("LEFT"), R: line("RIGHT") };

  async function run(kind: "open" | "save") {
    if (!latest) return;
    setBusy(kind);
    setFail(null);
    try {
      if (kind === "open") await openPdf(latest.id);
      else await downloadFile(`/reports/${latest.id}/pdf`, `rehabsense-report-${latest.id}.pdf`);
    } catch (e) {
      setFail(e instanceof Error ? e.message : "The PDF could not be produced.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="rc" aria-label="Latest report">
      <div className="rc-paper" aria-hidden="true">
        <div className="rc-paper-head">
          <span className="rc-logo">RehabSense</span>
          <span>Movement report</span>
        </div>
        <strong className="rc-paper-title">{patientName}</strong>
        <span className="rc-paper-sub">{latest ? `Made ${dateTime(latest.generated_at)}` : "Not made yet"}</span>
        <div className="rc-paper-table">
          <div className="rc-row rc-row-h"><span>Test</span><span>Left</span><span>Right</span><span>Balance</span></div>
          {tests.map((r, i) => {
            const L = r.legs.find((g) => g.leg === "LEFT");
            const R = r.legs.find((g) => g.leg === "RIGHT");
            const m = metricsFrom(r);
            return (
              <div key={r.id} className="rc-row">
                <span>{tests.length - i}</span>
                <span><i className="l" style={{ width: `${Math.min(100, ((L?.rom_deg_mean ?? 0) / 120) * 100)}%` }} /></span>
                <span><i className="r" style={{ width: `${Math.min(100, ((R?.rom_deg_mean ?? 0) / 120) * 100)}%` }} /></span>
                <span className={`tone-${balanceWord(m.lsi).tone}`}>{m.lsi != null ? `${m.lsi}%` : "–"}</span>
              </div>
            );
          })}
        </div>
        {trend.L && (
          <div className="rc-paper-chart">
            <svg viewBox="0 0 100 34" preserveAspectRatio="none">
              <polyline points={trend.L} fill="none" stroke="#2f6fed" strokeWidth="1.6" />
              {trend.R && <polyline points={trend.R} fill="none" stroke="#e0507a" strokeWidth="1.6" />}
            </svg>
          </div>
        )}
        <div className="rc-paper-lines"><i /><i /><i /><i className="short" /></div>
      </div>
      <div className="rc-copy">
        <span className="eyebrow">Latest report</span>
        <h3>{latest ? latest.title ?? "Movement progress report" : "No report yet"}</h3>
        <p>
          {latest
            ? `${latest.sessions ?? "Several"} sessions${latest.period_days ? ` over ${latest.period_days} days` : ""}, with every two-leg test in one table: reps, knee range, deepest bend and balance.`
            : "A report is made automatically when both legs of a test end, or press Generate report below."}
        </p>
        {latest && (
          <div className="rc-actions">
            <button type="button" className="button" onClick={() => void run("open")} disabled={busy !== null}>
              {busy === "open" ? <LoaderCircle className="spin" size={15} /> : <ExternalLink size={15} aria-hidden="true" />} Open PDF
            </button>
            <button type="button" className="button button-outline" onClick={() => void run("save")} disabled={busy !== null}>
              {busy === "save" ? <LoaderCircle className="spin" size={15} /> : <Download size={15} aria-hidden="true" />} Download
            </button>
          </div>
        )}
        {fail && <p className="fine-print mv-error">{fail}</p>}
      </div>
    </section>
  );
}
