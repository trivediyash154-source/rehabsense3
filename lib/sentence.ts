/**
 * Turn a shouted label ("SYNTHETIC LIVE REPLAY · SESSION 12") into plain
 * sentence case ("Synthetic live replay, session 12"), keeping acronyms.
 * Labels that are already mixed case are returned unchanged.
 */
const KEEP: Record<string, string> = {
  ESP32: "ESP32", IMU: "IMU", IMUS: "IMUs", FSR: "FSR", ROM: "ROM", LSI: "LSI", PDF: "PDF", CSV: "CSV",
  AI: "AI", MQI: "MQI", ML: "ML", USB: "USB", ID: "ID", API: "API", MPU6050: "MPU6050", V1: "v1", V2: "v2",
  OK: "OK", UTC: "UTC", HZ: "Hz", ACL: "ACL", RMS: "RMS", JSON: "JSON", WIFI: "Wi-Fi", WS: "WS", L: "L", R: "R",
  RFC: "RFC", TLS: "TLS", HMAC: "HMAC", PII: "PII", GDPR: "GDPR", OS: "OS", UI: "UI", SD: "SD",
};

export function sentence(text: string): string {
  if (!text || /[a-z]/.test(text)) return text;
  const words = text.replace(/\s+·\s+/g, ", ").split(/(\s+)/);
  let first = true;
  return words
    .map((w) => {
      if (/^\s+$/.test(w) || w === "") return w;
      const core = w.replace(/[^A-Z0-9]/g, "");
      const keep = KEEP[core];
      let out: string;
      if (keep) out = w.replace(core, keep);
      else if (first) out = w.charAt(0) + w.slice(1).toLowerCase();
      else out = w.toLowerCase();
      first = false;
      return out;
    })
    .join("");
}
