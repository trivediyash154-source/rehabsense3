/** Plain words for the limb symmetry index (operated range as % of the other leg). */
export function balanceWord(lsi: number | null): { word: string; tone: "ok" | "warn" | "low" | "none" } {
  if (lsi == null) return { word: "Needs both legs", tone: "none" };
  if (lsi >= 90) return { word: "Even", tone: "ok" };
  if (lsi >= 80) return { word: "Nearly even", tone: "warn" };
  return { word: "Uneven", tone: "low" };
}
