"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, FileDown, Play } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { WorkspaceHeader } from "@/components/workspace/WorkspaceShell";
import { HeroPlayer } from "@/components/replay/HeroPlayer";
import { sourceLabel } from "@/components/replay/ReplayStudio";
import { tooltipStyle, useChartColors } from "@/components/movement/Charts";
import type { Recording, RecordingLeg } from "@/lib/api/replay";
import { metricsFrom, planFrom, GOAL_LABEL } from "@/lib/exercisePlan";
import { balanceWord } from "@/lib/balance";
import { StageTrack } from "@/components/viz/StageTrack";
export { balanceWord };

type Side = "LEFT" | "RIGHT";

const shortDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "–";
const shortTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : "";

/**
 * The overview when real tests exist: replay the latest test, compare the two
 * legs, see the trend across tests, and what to work on next.
 */
export function KneeHome({ items, patientName, note }: { items: Recording[]; patientName: string | null; note?: string | null }) {
  const [index, setIndex] = useState(0);
  const rec = items[Math.min(index, items.length - 1)];
  const metrics = useMemo(() => metricsFrom(rec), [rec]);
  const plan = useMemo(() => planFrom(metrics), [metrics]);
  const pairs = items.filter((r) => r.kind === "PAIR").length;
  const first = patientName?.split(" ")[0];

  const pick = (i: number) => {
    setIndex(i);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="kh2">
      <WorkspaceHeader
        eyebrow="Overview"
        title={first ? `${first}'s knees, test by test` : "Latest knee tests"}
        lede="Replay any recorded test in 3D, see how the two legs compare, and what to work on next."
        stats={[
          { label: "Tests recorded", value: String(items.length) },
          { label: "With both legs", value: String(pairs) },
          { label: "Balance, this test", value: metrics.lsi != null ? `${metrics.lsi}%` : "–", tone: balanceWord(metrics.lsi).tone === "ok" ? "teal" : "amber" },
        ]}
      />

      {note && <p className="kh2-note">{note}</p>}
      <HeroPlayer items={items} index={index} onIndex={(i) => setIndex(Math.max(0, Math.min(items.length - 1, i)))} />

      <StageTrack stage={plan.stage.key} />

      <div className="kh2-row">
        <LeftRight rec={rec} lsi={metrics.lsi} operated={metrics.operated} />
        <NextSteps plan={plan} recId={rec.id} />
      </div>

      <Trend items={items} active={rec.id} />

      <TestList items={items} active={rec.id} onPick={pick} />
    </div>
  );
}

/* ------------------------------------------------------------------ */

function LeftRight({ rec, lsi, operated }: { rec: Recording; lsi: number | null; operated: Side }) {
  const L = rec.legs.find((g) => g.leg === "LEFT");
  const R = rec.legs.find((g) => g.leg === "RIGHT");
  const rows: { label: string; unit: string; get: (g?: RecordingLeg) => number | null }[] = [
    { label: "Deepest bend", unit: "°", get: (g) => g?.peak_flexion_deg ?? null },
    { label: "Average range per bend", unit: "°", get: (g) => g?.rom_deg_mean ?? null },
    { label: "Bends counted", unit: "", get: (g) => g?.repetitions ?? null },
    { label: "Time recorded", unit: "s", get: (g) => g?.duration_s ?? null },
  ];
  const b = balanceWord(lsi);
  return (
    <section className="kh2-card lr">
      <header>
        <h3>Left and right, side by side</h3>
        <p>Longer bar means more. Both legs should end up about the same.</p>
      </header>
      <div className="lr-legend" aria-hidden="true">
        <span className="l">Left{operated === "LEFT" ? " (operated)" : ""}</span>
        <span className="r">Right{operated === "RIGHT" ? " (operated)" : ""}</span>
      </div>
      <div className="lr-rows">
        {rows.map((row) => {
          const a = row.get(L);
          const c = row.get(R);
          const max = Math.max(1, Math.abs(a ?? 0), Math.abs(c ?? 0));
          const f = (v: number | null) => (v == null ? "–" : `${Math.round(v)}${row.unit}`);
          return (
            <div key={row.label} className="lr-row">
              <span className="lr-val l">{f(a)}</span>
              <div className="lr-bar l"><i style={{ width: `${a == null ? 0 : (Math.abs(a) / max) * 100}%` }} /></div>
              <span className="lr-label">{row.label}</span>
              <div className="lr-bar r"><i style={{ width: `${c == null ? 0 : (Math.abs(c) / max) * 100}%` }} /></div>
              <span className="lr-val r">{f(c)}</span>
            </div>
          );
        })}
      </div>
      <div className={`lr-balance tone-${b.tone}`}>
        <div>
          <strong>{lsi != null ? `${lsi}%` : "–"}</strong>
          <span>{b.word}</span>
        </div>
        <p>
          {lsi != null
            ? `The ${operated.toLowerCase()} knee moved through ${lsi}% of the other knee's range. Physios usually look for 90% or more before harder exercise.`
            : "Record both legs together to see how evenly they move."}
        </p>
      </div>
    </section>
  );
}

function NextSteps({ plan, recId }: { plan: ReturnType<typeof planFrom>; recId: number }) {
  return (
    <section className="kh2-card ns">
      <header>
        <span className="ns-stage">{plan.stage.title}</span>
        <h3>What to work on</h3>
        <p>{plan.stage.summary}</p>
      </header>
      <ol className="ns-list">
        {plan.doList.slice(0, 3).map(({ exercise, why }) => (
          <li key={exercise.id}>
            <Link href={`/workspace/exercises?rec=${recId}`} className="ns-thumb" aria-label={`Video for ${exercise.name}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`https://i.ytimg.com/vi/${exercise.video}/mqdefault.jpg`} alt="" loading="lazy"
                onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
              <Play size={14} aria-hidden="true" />
            </Link>
            <div>
              <span className={`ns-goal g-${exercise.goal}`}>{GOAL_LABEL[exercise.goal]}</span>
              <strong>{exercise.name}</strong>
              <p>{why}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="ns-avoid"><strong>Avoid for now:</strong> {plan.avoid.slice(0, 3).map((a) => a.name.toLowerCase()).join(", ")}.</p>
      <Link href={`/workspace/exercises?rec=${recId}`} className="button button-outline">
        Videos and full plan <ArrowRight size={15} aria-hidden="true" />
      </Link>
      <p className="ns-note">Suggestions from the recorded numbers, not medical advice. Follow your physiotherapist.</p>
    </section>
  );
}

function Trend({ items, active }: { items: Recording[]; active: number }) {
  const c = useChartColors();
  const patientId = items.find((r) => r.id === active)?.patient_id;
  const data = useMemo(
    () =>
      items
        .filter((r) => r.patient_id === patientId)
        .slice()
        .reverse()
        .map((r, i) => {
          const L = r.legs.find((g) => g.leg === "LEFT");
          const R = r.legs.find((g) => g.leg === "RIGHT");
          return {
            n: i + 1,
            label: `${shortDate(r.started_at)} ${shortTime(r.started_at)}`,
            L: L?.rom_deg_mean != null ? Math.round(L.rom_deg_mean) : null,
            R: R?.rom_deg_mean != null ? Math.round(R.rom_deg_mean) : null,
          };
        }),
    [items, patientId],
  );
  if (data.length < 2) return null;
  return (
    <section className="kh2-card tr">
      <header>
        <h3>Range across tests</h3>
        <p>Average knee range per bend in each test, oldest on the left. Lines that meet mean the legs are evening out.</p>
      </header>
      <ResponsiveContainer width="100%" height={240}>
        <AreaChart data={data} margin={{ top: 10, right: 16, bottom: 4, left: -12 }}>
          <CartesianGrid stroke={c.grid} vertical={false} />
          <XAxis dataKey="n" tick={{ fill: c.tick, fontSize: 12 }} stroke={c.grid} tickFormatter={(v) => `Test ${v}`} />
          <YAxis tick={{ fill: c.tick, fontSize: 12 }} stroke={c.grid} unit="°" />
          <Tooltip contentStyle={tooltipStyle} labelFormatter={(_, p) => p?.[0]?.payload?.label ?? ""}
            formatter={(v: number, n: string) => [`${v}°`, n === "L" ? "Left knee" : "Right knee"]} />
          <defs>
            <linearGradient id="ga-l" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={c.left} stopOpacity={0.28} /><stop offset="1" stopColor={c.left} stopOpacity={0} /></linearGradient>
            <linearGradient id="ga-r" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={c.right} stopOpacity={0.22} /><stop offset="1" stopColor={c.right} stopOpacity={0} /></linearGradient>
          </defs>
          <Area type="monotone" dataKey="L" stroke={c.left} strokeWidth={3} fill="url(#ga-l)" dot={{ r: 5, fill: c.left, strokeWidth: 2, stroke: "var(--panel)" }} connectNulls isAnimationActive={false} />
          <Area type="monotone" dataKey="R" stroke={c.right} strokeWidth={3} fill="url(#ga-r)" dot={{ r: 5, fill: c.right, strokeWidth: 2, stroke: "var(--panel)" }} connectNulls isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
      <div className="tr-legend"><span className="l">Left knee</span><span className="r">Right knee</span></div>
    </section>
  );
}

function TestList({ items, active, onPick }: { items: Recording[]; active: number; onPick: (i: number) => void }) {
  return (
    <section className="kh2-card tl">
      <header>
        <h3>All tests</h3>
        <p>Newest first. Pick one to replay it at the top of the page.</p>
      </header>
      <ul>
        {items.map((r, i) => {
          const m = metricsFrom(r);
          const b = balanceWord(m.lsi);
          const L = r.legs.find((g) => g.leg === "LEFT");
          const R = r.legs.find((g) => g.leg === "RIGHT");
          return (
            <li key={r.id} className={r.id === active ? "is-on" : ""}>
              <div className="tl-when">
                <strong>{shortDate(r.started_at)}</strong>
                <span>{shortTime(r.started_at)}</span>
              </div>
              <div className="tl-who">
                <span>{r.patient_name ?? "Patient"}</span>
                <small>{sourceLabel(r.mode)}, {r.kind === "PAIR" ? "both legs" : "one leg"}</small>
              </div>
              <div className="tl-deg">
                <span className="l">L {L?.peak_flexion_deg != null ? `${Math.round(L.peak_flexion_deg)}°` : "–"}</span>
                <span className="r">R {R?.peak_flexion_deg != null ? `${Math.round(R.peak_flexion_deg)}°` : "–"}</span>
              </div>
              <span className={`tl-bal tone-${b.tone}`}>{m.lsi != null ? `${m.lsi}% ${b.word.toLowerCase()}` : b.word}</span>
              <div className="tl-act">
                <button type="button" className="button button-small" onClick={() => onPick(i)} aria-label={`Replay the test from ${shortDate(r.started_at)}`}>
                  <Play size={13} aria-hidden="true" /> Replay
                </button>
                <Link href="/workspace/reports" className="button button-small button-outline" aria-label="Open the report">
                  <FileDown size={13} aria-hidden="true" /> Report
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
