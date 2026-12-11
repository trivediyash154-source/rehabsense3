/**
 * Where a number comes from. Every reading in the product carries one of
 * these, so measured sensor data is never confused with what is derived from
 * it, what a model predicted, or what is only an illustration.
 */
export type ProvKind = "measured" | "derived" | "ml" | "estimate" | "illustrative" | "unavailable";

const LABEL: Record<ProvKind, string> = {
  measured: "Measured",
  derived: "Derived",
  ml: "ML prediction",
  estimate: "Estimate",
  illustrative: "Illustrative",
  unavailable: "Unavailable",
};

export const PROV_HELP: Record<ProvKind, string> = {
  measured: "Read directly from a sensor (after calibration and filtering).",
  derived: "Calculated from measured signals with a stated formula, e.g. knee angle = shank tilt + thigh tilt.",
  ml: "Output of a machine-learning model, shown with its confidence. Not clinically validated.",
  estimate: "A rule-of-thumb or approximate value; treat as indicative only.",
  illustrative: "A picture or animation to explain something; not data from this person.",
  unavailable: "Not recorded or not computable for this session.",
};

function Glyph({ k }: { k: ProvKind }) {
  switch (k) {
    case "measured":
      return <svg viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="4" fill="currentColor" /></svg>;
    case "derived":
      return <svg viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M5 1.5 A3.5 3.5 0 0 1 5 8.5 Z" fill="currentColor" /></svg>;
    case "ml":
      return <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M5 0.8 L6.2 3.8 L9.2 5 L6.2 6.2 L5 9.2 L3.8 6.2 L0.8 5 L3.8 3.8 Z" fill="currentColor" /></svg>;
    case "estimate":
      return <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1 6 Q3 2 5 5 T9 4" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>;
    case "illustrative":
      return <svg viewBox="0 0 10 10" aria-hidden="true"><rect x="1.5" y="1.5" width="7" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2 1.4" /></svg>;
    default:
      return <svg viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="3.6" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M2.4 7.6 L7.6 2.4" stroke="currentColor" strokeWidth="1.4" /></svg>;
  }
}

export function Prov({ k, label }: { k: ProvKind; label?: string }) {
  return (
    <span className={`prov prov-${k}`} title={PROV_HELP[k]}>
      <Glyph k={k} />
      {label ?? LABEL[k]}
    </span>
  );
}

/** A one-line key for the tags used on a page. */
export function ProvLegend({ kinds }: { kinds: ProvKind[] }) {
  return (
    <details className="prov-legend">
      <summary>
        <span>Data tags</span>
        {kinds.map((k) => <Prov key={k} k={k} />)}
        <span className="prov-more">What they mean</span>
      </summary>
      <dl>
        {kinds.map((k) => (
          <div key={k}><dt><Prov k={k} /></dt><dd>{PROV_HELP[k]}</dd></div>
        ))}
      </dl>
    </details>
  );
}
