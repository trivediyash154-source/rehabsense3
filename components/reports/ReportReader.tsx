"use client";

import { useMemo } from "react";
import { Printer } from "lucide-react";
import { Prov } from "@/components/ui/Prov";
import { useApi } from "@/lib/api/movement";
import { replayApi, type LegMotion } from "@/lib/api/replay";
import { useAnalyses } from "@/components/overview/Evidence";
import { useRecordingMotion } from "@/components/replay/ReplayStudio";
import { bilateral, cyclogramStats, repStats } from "@/lib/biomech";
import { metricsFrom } from "@/lib/exercisePlan";
import { balanceWord } from "@/lib/balance";

type Side = "LEFT" | "RIGHT";
const f = (v: number | null | undefined, d = 1, u = "") => {
  if (v == null || !Number.isFinite(v)) return "–";
  const s = v.toFixed(d);
  return `${/^-0(\.0+)?$/.test(s) ? s.slice(1) : s}${u}`;
};
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "–");

const SECTIONS = [
  ["summary", "1. Summary"],
  ["results", "2. Results by test"],
  ["latest", "3. Latest test in detail"],
  ["models", "4. Model outputs"],
  ["method", "5. Method and data provenance"],
  ["limits", "6. Limitations"],
] as const;

/**
 * The report as a structured document on screen: numbered sections, every
 * figure tagged with its provenance, method and limitations stated. Printable
 * as is; the PDF carries the same structure.
 */
export function ReportReader({ patientId, patientName }: { patientId: number; patientName: string }) {
  const list = useApi(() => replayApi.recordings(patientId), [patientId]);
  const items = useMemo(() => list.data?.items ?? [], [list.data]);
  const latest = items[0] ?? null;
  const { legs } = useRecordingMotion(latest);
  const an = useAnalyses(latest);
  if (!items.length) return null;

  const m = metricsFrom(latest!);
  const pairs = items.filter((r) => r.kind === "PAIR");
  const first = items[items.length - 1];
  const stats = legs.LEFT && legs.RIGHT ? cyclogramStats(bilateral(legs.LEFT, legs.RIGHT)) : null;
  const rs = (s: Side) => repStats((an[s]?.repetitions ?? []).filter((r) => r.kind?.toLowerCase().includes("rep")));
  const quality = (s: Side) => (an[s]?.session_assessment?.quality ?? null) as { mqi?: number; confidence?: number } | null;
  const act = (s: Side) => an[s]?.summary?.activity as { model?: string; seconds_by_activity?: Record<string, number>; classified_seconds?: number } | undefined;

  return (
    <section className="rr" aria-label="Structured report">
      <nav className="rr-toc" aria-label="Report sections">
        <strong>Report contents</strong>
        <ol>{SECTIONS.map(([id, label]) => <li key={id}><a href={`#rr-${id}`}>{label}</a></li>)}</ol>
        <button type="button" className="button button-outline" onClick={() => window.print()}>
          <Printer size={15} aria-hidden="true" /> Print this report
        </button>
      </nav>

      <article className="rr-doc">
        <header className="rr-cover">
          <span className="rr-brand">RehabSense</span>
          <h2>Lower-limb movement report</h2>
          <dl>
            <div><dt>Person</dt><dd>{patientName}</dd></div>
            <div><dt>Tests</dt><dd>{items.length} ({pairs.length} with both limbs)</dd></div>
            <div><dt>Period</dt><dd>{when(first.started_at)} to {when(latest!.started_at)}</dd></div>
            <div><dt>Involved limb</dt><dd>{latest!.operated_leg ? latest!.operated_leg.toLowerCase() : "not set (assumed: the limb that bent less)"}</dd></div>
          </dl>
          <p className="rr-banner">Research prototype output. Not a medical record, not a diagnosis.</p>
        </header>

        <section id="rr-summary">
          <h3>1. Summary</h3>
          <table className="rr-t">
            <tbody>
              <tr><th>Involved knee, deepest bend (latest test)</th><td>{f(m.opPeak, 0, "°")}</td><td><Prov k="derived" /></td></tr>
              <tr><th>Involved knee, mean range per repetition</th><td>{f(m.opRange, 1, "°")}</td><td><Prov k="derived" /></td></tr>
              <tr><th>Other knee, mean range per repetition</th><td>{f(m.otherRange, 1, "°")}</td><td><Prov k="derived" /></td></tr>
              <tr><th>Limb symmetry index</th><td>{m.lsi != null ? `${m.lsi}% (${balanceWord(m.lsi).word.toLowerCase()})` : "–"}</td><td><Prov k="derived" /></td></tr>
              <tr><th>Mean distance from symmetry (cyclogram)</th><td>{stats ? f(stats.deviation, 1, "°") : "–"}</td><td><Prov k={stats ? "derived" : "unavailable"} /></td></tr>
              <tr><th>Knee-to-knee correlation</th><td>{stats ? `r = ${stats.r.toFixed(2)}` : "–"}</td><td><Prov k={stats ? "derived" : "unavailable"} /></td></tr>
            </tbody>
          </table>
        </section>

        <section id="rr-results">
          <h3>2. Results by test</h3>
          <div className="rr-scroll">
            <table className="rr-grid">
              <thead><tr><th>Test</th><th>Date</th><th>Source</th><th>Reps L / R</th><th>Mean range L / R</th><th>Deepest L / R</th><th>LSI</th></tr></thead>
              <tbody>
                {items.slice().reverse().map((r, i) => {
                  const L = r.legs.find((g) => g.leg === "LEFT");
                  const R = r.legs.find((g) => g.leg === "RIGHT");
                  const lsi = metricsFrom(r).lsi;
                  return (
                    <tr key={r.id}>
                      <td>{i + 1}</td>
                      <td>{when(r.started_at)}</td>
                      <td>{r.mode === "UNVERIFIED" || r.mode === "LIVE" ? "Real ESP32" : (r.mode ?? "unknown").toLowerCase()}</td>
                      <td>{L?.repetitions ?? "–"} / {R?.repetitions ?? "–"}</td>
                      <td>{f(L?.rom_deg_mean, 0, "°")} / {f(R?.rom_deg_mean, 0, "°")}</td>
                      <td>{f(L?.peak_flexion_deg, 0, "°")} / {f(R?.peak_flexion_deg, 0, "°")}</td>
                      <td>{lsi != null ? `${lsi}%` : "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="rr-note"><Prov k="derived" /> Ranges and depths are knee-flexion estimates from two IMUs per limb.</p>
        </section>

        <section id="rr-latest">
          <h3>3. Latest test in detail</h3>
          <div className="rr-two">
            <MiniCyclogram legs={legs} />
            <table className="rr-t">
              <thead><tr><th /><th>Left</th><th>Right</th><th /></tr></thead>
              <tbody>
                <tr><th>Repetitions</th><td>{rs("LEFT").n || "–"}</td><td>{rs("RIGHT").n || "–"}</td><td><Prov k="derived" /></td></tr>
                <tr><th>Mean range</th><td>{f(rs("LEFT").romMean, 1, "°")}</td><td>{f(rs("RIGHT").romMean, 1, "°")}</td><td><Prov k="derived" /></td></tr>
                <tr><th>Rep-to-rep variation</th><td>{f(rs("LEFT").romCv, 1, "%")}</td><td>{f(rs("RIGHT").romCv, 1, "%")}</td><td><Prov k="derived" /></td></tr>
                <tr><th>First to last third</th><td>{f(rs("LEFT").romDrift, 0, "%")}</td><td>{f(rs("RIGHT").romDrift, 0, "%")}</td><td><Prov k="derived" /></td></tr>
                <tr><th>Peak angular speed</th><td>{f(rs("LEFT").velMean, 0, "°/s")}</td><td>{f(rs("RIGHT").velMean, 0, "°/s")}</td><td><Prov k="derived" /></td></tr>
                <tr><th>Smoothness (SPARC)</th><td>{f(rs("LEFT").sparcMedian, 2)}</td><td>{f(rs("RIGHT").sparcMedian, 2)}</td><td><Prov k="derived" /></td></tr>
                <tr><th>Heel peak (ADC 0–1)</th><td>{f(rs("LEFT").forceMean, 2)}</td><td>{f(rs("RIGHT").forceMean, 2)}</td><td><Prov k="measured" /></td></tr>
              </tbody>
            </table>
          </div>
        </section>

        <section id="rr-models">
          <h3>4. Model outputs</h3>
          <table className="rr-t">
            <thead><tr><th /><th>Left board</th><th>Right board</th><th /></tr></thead>
            <tbody>
              <tr>
                <th>Activity (most frequent label)</th>
                {(["LEFT", "RIGHT"] as Side[]).map((s) => {
                  const a = act(s);
                  const top = a?.seconds_by_activity ? Object.entries(a.seconds_by_activity).sort((x, y) => y[1] - x[1])[0] : null;
                  return <td key={s}>{top ? `${top[0]} (${Math.round(top[1])} of ${Math.round(a!.classified_seconds ?? 0)} s)` : "–"}</td>;
                })}
                <td><Prov k="ml" /></td>
              </tr>
              <tr>
                <th>Movement quality index</th>
                {(["LEFT", "RIGHT"] as Side[]).map((s) => {
                  const q = quality(s);
                  return <td key={s}>{q?.mqi != null ? `${q.mqi.toFixed(1)} (confidence ${q.confidence?.toFixed(2) ?? "–"})` : "–"}</td>;
                })}
                <td><Prov k="estimate" label="Research metric" /></td>
              </tr>
            </tbody>
          </table>
          <p className="rr-note">Validation status: hardware {an.LEFT?.validation?.rehabsense_hardware?.toLowerCase().replace(/_/g, " ") ?? "not validated"}, clinical {an.LEFT?.validation?.clinical?.toLowerCase().replace(/_/g, " ") ?? "not validated"}.</p>
        </section>

        <section id="rr-method">
          <h3>5. Method and data provenance</h3>
          <dl className="rr-method">
            <div><dt><Prov k="measured" /></dt><dd>Accelerometer and gyroscope magnitudes of the thigh and shank IMUs (MPU6050, about 100 Hz); heel force-sensitive resistor as a raw ADC value normalised 0–1.</dd></div>
            <div><dt><Prov k="derived" /></dt><dd>Segment tilt by IMU fusion relative to the standing calibration; knee flexion = shank tilt + thigh tilt; repetitions by peak detection; range, peak angular speed and SPARC per repetition; LSI = involved ÷ other × 100; cyclogram distance = mean |L − R| ÷ √2.</dd></div>
            <div><dt><Prov k="ml" /></dt><dd>Activity labels from a window classifier over IMU features, with mean confidence.</dd></div>
            <div><dt><Prov k="estimate" label="Research metric" /></dt><dd>Movement quality index: equal-weight composite of timing, smoothness, heel-load and repetition consistency; missing components are listed, not imputed.</dd></div>
            <div><dt><Prov k="unavailable" /></dt><dd>Goniometer comparison, force in newtons, clinical validation, diagnosis.</dd></div>
          </dl>
        </section>

        <section id="rr-limits">
          <h3>6. Limitations</h3>
          <ul className="rr-limits">
            <li>Knee angles are estimates and have not been compared against a goniometer.</li>
            <li>Separate boards per limb are aligned at their first sample; timing differences can include a start offset.</li>
            <li>Heel force is uncalibrated: compare sides and trends, not absolute values.</li>
            <li>The activity model and quality index are research outputs, not clinically validated.</li>
            <li>RehabSense is a research prototype, not a medical device.</li>
          </ul>
        </section>
      </article>
    </section>
  );
}

/** A small 2D angle–angle diagram of the latest test for the printed page. */
function MiniCyclogram({ legs }: { legs: Partial<Record<Side, LegMotion>> }) {
  const d = useMemo(() => {
    if (!legs.LEFT || !legs.RIGHT) return null;
    const p = bilateral(legs.LEFT, legs.RIGHT, 0.2);
    let max = 30;
    for (let i = 0; i < p.L.length; i++) max = Math.max(max, p.L[i], p.R[i]);
    max = Math.ceil(max / 30) * 30;
    const s = (v: number) => (Math.max(0, Math.min(max, v)) / max) * 180;
    let path = "";
    for (let i = 0; i < p.L.length; i++) path += `${i ? "L" : "M"}${(20 + s(p.L[i])).toFixed(1)},${(200 - s(p.R[i])).toFixed(1)}`;
    return { path, max };
  }, [legs]);
  if (!d) return <div className="rr-mini is-off"><Prov k="unavailable" /> Needs both limbs.</div>;
  return (
    <figure className="rr-mini">
      <svg viewBox="0 0 210 215" role="img" aria-label="Left knee against right knee for the latest test">
        <rect x="20" y="20" width="180" height="180" className="rr-mini-bg" />
        <line x1="20" y1="200" x2="200" y2="20" className="rr-mini-sym" />
        <path d={d.path} className="rr-mini-path" />
        <text x="110" y="214" textAnchor="middle" className="rr-mini-l">Left knee (0–{d.max}°)</text>
        <text x="8" y="110" textAnchor="middle" transform="rotate(-90 8 110)" className="rr-mini-r">Right knee</text>
      </svg>
      <figcaption>Angle–angle diagram. The dashed line is L = R.</figcaption>
    </figure>
  );
}
