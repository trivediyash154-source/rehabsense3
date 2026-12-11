"use client";

import Link from "next/link";
import { useMemo } from "react";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Play } from "lucide-react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { WorkspaceHeader } from "@/components/workspace/WorkspaceShell";
import { tooltipStyle, useChartColors } from "@/components/movement/Charts";
import { balanceWord } from "@/lib/balance";
import type { Recording } from "@/lib/api/replay";
import { metricsFrom } from "@/lib/exercisePlan";
import { useCountUp } from "@/lib/useCountUp";

type Side = "LEFT" | "RIGHT";

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "Undated";

/** Progress across recorded knee tests: each leg's range, and the balance between them. */
export function TestProgress({ items }: { items: Recording[] }) {
  const c = useChartColors();
  const tests = useMemo(() => items.slice().reverse(), [items]); // oldest first
  const rows = useMemo(
    () =>
      tests.map((r, i) => {
        const leg = (s: Side) => r.legs.find((g) => g.leg === s);
        const m = metricsFrom(r);
        return {
          n: i + 1,
          id: r.id,
          label: when(r.started_at),
          L: leg("LEFT")?.rom_deg_mean != null ? Math.round(leg("LEFT")!.rom_deg_mean!) : null,
          R: leg("RIGHT")?.rom_deg_mean != null ? Math.round(leg("RIGHT")!.rom_deg_mean!) : null,
          lsi: m.lsi,
        };
      }),
    [tests],
  );
  const first = rows[0];
  const last = rows[rows.length - 1];
  const name = items[0]?.patient_name;
  const op = items[0]?.operated_leg;
  const withLsi = rows.filter((r) => r.lsi != null);

  return (
    <>
      <WorkspaceHeader
        eyebrow="Progress"
        title={name ? `How ${name.split(" ")[0]}'s knees have changed` : "How the knees have changed"}
        lede={`${rows.length} recorded test${rows.length === 1 ? "" : "s"}, from ${first.label} to ${last.label}. Range is the average knee bend per repetition.`}
      />

      <section className="pgx-compare" aria-label="First test against latest test">
        <Change title="Left knee range" from={first.L} to={last.L} unit="°" side="l" note={op === "LEFT" ? "involved" : undefined} />
        <Change title="Right knee range" from={first.R} to={last.R} unit="°" side="r" note={op === "RIGHT" ? "involved" : undefined} />
        <Change title="Balance between legs" from={first.lsi} to={last.lsi} unit="%" side="b"
          note={last.lsi != null ? balanceWord(last.lsi).word.toLowerCase() : undefined} />
      </section>

      <div className="pgx-charts">
        <section className="kh2-card">
          <header>
            <h3>Range of each knee, test by test</h3>
            <p>Oldest test on the left. The involved knee should converge towards the other one.</p>
          </header>
          <ResponsiveContainer width="100%" height={260}>
            <AreaChart data={rows} margin={{ top: 10, right: 16, bottom: 4, left: -12 }}>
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

        <section className="kh2-card">
          <header>
            <h3>Balance, test by test</h3>
            <p>Involved knee&apos;s range as a share of the other knee&apos;s (limb symmetry index). The dashed line is 90%, a common reference threshold.</p>
          </header>
          {withLsi.length ? (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={rows} margin={{ top: 10, right: 16, bottom: 4, left: -12 }}>
                <CartesianGrid stroke={c.grid} vertical={false} />
                <XAxis dataKey="n" tick={{ fill: c.tick, fontSize: 12 }} stroke={c.grid} tickFormatter={(v) => `Test ${v}`} />
                <YAxis tick={{ fill: c.tick, fontSize: 12 }} stroke={c.grid} unit="%" domain={[0, (max: number) => Math.max(110, Math.ceil(max / 10) * 10)]} />
                <Tooltip contentStyle={tooltipStyle} labelFormatter={(_, p) => p?.[0]?.payload?.label ?? ""}
                  formatter={(v: number) => [`${v}%`, "Balance"]} />
                <ReferenceLine y={90} stroke={c.teal} strokeDasharray="5 4" />
                <Bar dataKey="lsi" radius={[8, 8, 0, 0]} isAnimationActive={false}>
                  {rows.map((r) => (
                    <Cell key={r.id} fill={r.lsi == null ? c.grid : r.lsi >= 90 ? c.teal : r.lsi >= 80 ? c.amber : c.coral} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <p className="ex-empty">Balance needs both legs recorded in the same test.</p>
          )}
        </section>
      </div>

      <section className="kh2-card pgx-list">
        <header>
          <h3>Every test</h3>
          <p>Open one to replay it in 3D.</p>
        </header>
        <ol>
          {rows.slice().reverse().map((r) => {
            const b = balanceWord(r.lsi);
            return (
              <li key={r.id}>
                <span className="pgx-n">Test {r.n}</span>
                <span className="pgx-when">{r.label}</span>
                <span className="tl-deg"><span className="l">L {r.L ?? "–"}°</span><span className="r">R {r.R ?? "–"}°</span></span>
                <span className={`tl-bal tone-${b.tone}`}>{r.lsi != null ? `${r.lsi}%` : "–"}</span>
                <Link href={`/workspace/live?rec=${r.id}`} className="button button-small button-outline">
                  <Play size={13} aria-hidden="true" /> Replay
                </Link>
              </li>
            );
          })}
        </ol>
      </section>
    </>
  );
}

function Change({ title, from, to, unit, side, note }: {
  title: string; from: number | null; to: number | null; unit: string; side: "l" | "r" | "b"; note?: string;
}) {
  const d = from != null && to != null ? to - from : null;
  const shown = useCountUp(to);
  const Icon = d == null || d === 0 ? ArrowRight : d > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <div className={`pgx-change s-${side}`}>
      <span className="pgx-title">{title}{note && <em>{note}</em>}</span>
      <div className="pgx-vals">
        <span>{from ?? "–"}{from != null ? unit : ""}</span>
        <ArrowRight size={16} aria-hidden="true" />
        <strong>{shown ?? "–"}{shown != null ? unit : ""}</strong>
      </div>
      <span className={`pgx-delta ${d == null ? "" : d >= 0 ? "up" : "down"}`}>
        <Icon size={14} aria-hidden="true" />
        {d == null ? "Needs two tests" : `${d > 0 ? "+" : ""}${d}${unit} since the first test`}
      </span>
    </div>
  );
}
