"use client";

import { useCountUp } from "@/lib/useCountUp";

/**
 * A goniometer-style dial for one knee: the track runs from straight (0°)
 * to 150°, the tinted arc shows the deepest bend reached in the test, the
 * needle follows the replay, and a small mark shows the 120° goal.
 */
const SWEEP = 240; // degrees of dial used for 0..MAX
const MAX = 150;
const START = 150; // dial angle (deg, SVG polar, 0 = east, clockwise) where 0° knee sits

function polar(cx: number, cy: number, r: number, a: number) {
  const t = (a * Math.PI) / 180;
  return [cx + r * Math.cos(t), cy + r * Math.sin(t)];
}

function arc(cx: number, cy: number, r: number, from: number, to: number) {
  const [x1, y1] = polar(cx, cy, r, from);
  const [x2, y2] = polar(cx, cy, r, to);
  const large = to - from > 180 ? 1 : 0;
  return `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}`;
}

const toDial = (deg: number) => START + (Math.max(0, Math.min(MAX, deg)) / MAX) * SWEEP;

export function KneeGauge({ side, now, peak, operated, goal = 120 }: {
  side: "LEFT" | "RIGHT";
  now: number | null;
  peak: number | null;
  operated?: boolean;
  goal?: number;
}) {
  const cx = 100;
  const cy = 100;
  const r = 78;
  const k = side === "LEFT" ? "l" : "r";
  const needle = now == null ? null : toDial(now);
  const [nx, ny] = needle == null ? [cx, cy] : polar(cx, cy, r - 14, needle);
  const [gx1, gy1] = polar(cx, cy, r - 13, toDial(goal));
  const [gx2, gy2] = polar(cx, cy, r + 13, toDial(goal));
  const ticks = [0, 30, 60, 90, 120, 150];
  const peakShown = useCountUp(peak == null ? null : Math.round(peak));
  return (
    <figure className={`kg kg-${k}`}>
      <svg viewBox="0 0 200 172" role="img"
        aria-label={`${side === "LEFT" ? "Left" : "Right"} knee: now ${now == null ? "no reading" : `${Math.round(now)} degrees`}, deepest ${peak == null ? "no reading" : `${Math.round(peak)} degrees`}`}>
        <defs>
          <linearGradient id={`kg-grad-${k}`} x1="0" x2="1" y1="1" y2="0">
            <stop offset="0" className="kg-stop-a" />
            <stop offset="1" className="kg-stop-b" />
          </linearGradient>
        </defs>
        <path d={arc(cx, cy, r, START, START + SWEEP)} className="kg-track" />
        {peakShown != null && peakShown > 0 && (
          <path d={arc(cx, cy, r, START, toDial(peakShown))} className="kg-fill" stroke={`url(#kg-grad-${k})`} />
        )}
        {ticks.map((t) => {
          const [x1, y1] = polar(cx, cy, r + 14, toDial(t));
          const [tx, ty] = polar(cx, cy, r + 25, toDial(t));
          const [x2, y2] = polar(cx, cy, r + 9, toDial(t));
          return (
            <g key={t}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} className="kg-tick" />
              <text x={tx} y={ty} className="kg-tick-label" textAnchor="middle" dominantBaseline="middle">{t}</text>
            </g>
          );
        })}
        <line x1={gx1} y1={gy1} x2={gx2} y2={gy2} className="kg-goal" />
        {needle != null && (
          <>
            <line x1={cx} y1={cy} x2={nx} y2={ny} className="kg-needle" />
            <circle cx={nx} cy={ny} r={5} className="kg-needle-tip" />
          </>
        )}
        <circle cx={cx} cy={cy} r={4} className="kg-hub" />
        <text x={cx} y={cy + 34} textAnchor="middle" className="kg-now">{now == null ? "–" : `${Math.round(now)}°`}</text>
        <text x={cx} y={cy + 52} textAnchor="middle" className="kg-now-label">bend now</text>
      </svg>
      <figcaption>
        <span className="kg-name">{side === "LEFT" ? "Left knee" : "Right knee"}{operated && <em>involved</em>}</span>
        <span className="kg-peak"><strong>{peakShown == null ? "–" : `${peakShown}°`}</strong> deepest</span>
      </figcaption>
    </figure>
  );
}

/** A ring for the balance between the legs (limb symmetry index). */
export function BalanceRing({ lsi, word, tone }: { lsi: number | null; word: string; tone: string }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const shown = useCountUp(lsi);
  const pct = shown == null ? 0 : Math.max(0, Math.min(100, shown));
  return (
    <div className={`br tone-${tone}`}>
      <svg viewBox="0 0 88 88" aria-hidden="true">
        <circle cx="44" cy="44" r={r} className="br-track" />
        <circle cx="44" cy="44" r={r} className="br-fill" strokeDasharray={`${(pct / 100) * c} ${c}`} transform="rotate(-90 44 44)" />
        <circle cx="44" cy="44" r={r} className="br-goal" strokeDasharray={`1.5 ${c}`} strokeDashoffset={-(0.9 * c)} transform="rotate(-90 44 44)" />
      </svg>
      <div className="br-copy">
        <strong>{shown == null ? "–" : `${shown}%`}</strong>
        <span>Balance: {word.toLowerCase()}</span>
        <small>Involved knee&apos;s range as a % of the other (limb symmetry index). 90% is a common reference.</small>
      </div>
    </div>
  );
}
