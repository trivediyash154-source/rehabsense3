"use client";

import { Cpu } from "lucide-react";
import { movementApi, useApi } from "@/lib/api/movement";
import { dateTime, num } from "@/lib/movement-format";
import { Failure, Loading, Panel } from "./Bits";
import { PROVENANCE_BADGE, ProvenanceLegend } from "./Provenance";

/**
 * Every device the server has seen, with where its data comes from. Demo and
 * replay sources are simulators by declaration: they are never shown as a
 * connected physical ESP32.
 */
export function DeviceProvenanceView() {
  const { data, error, loading, reload } = useApi(movementApi.devices, []);
  const devices = data?.items ?? [];
  const physical = devices.filter((d) => d.provenance === "PHYSICAL_REGISTERED");
  return (
    <>
      <Panel eyebrow="Data sources" title="Where a recording can come from"
        footer="Decided once, when a board connects, from how it signs in: never from the data or the board's name. Only a registered board with its own key counts as hardware evidence.">
        <ProvenanceLegend />
      </Panel>

      <Panel eyebrow="Devices" title={`${devices.length} boards seen, ${physical.length} registered`}>
        {loading && !data ? <Loading what="devices" /> : error ? <Failure error={error} retry={reload} /> : devices.length === 0 ? (
          <p className="mv-empty">No device has connected yet.</p>
        ) : (
          <ul className="dvc">
            {devices.map((d) => {
              const nonPhysical = d.provenance && ["SYNTHETIC_DEMONSTRATION", "PUBLIC_DATASET_REPLAY", "SIMULATED"].includes(d.provenance);
              const online = d.status === "ONLINE" && !nonPhysical;
              const recs = Object.values(d.recordings_by_provenance).reduce((a, n) => a + n, 0);
              const leg = /left/i.test(d.device_id) ? "Left leg" : /right/i.test(d.device_id) ? "Right leg" : null;
              return (
                <li key={d.id} className={`dvc-card ${nonPhysical ? "is-virtual" : "is-real"} ${online ? "is-online" : ""}`}>
                  <div className="dvc-top">
                    <span className="dvc-icon"><Cpu size={20} aria-hidden="true" /></span>
                    <div className="dvc-name">
                      <strong>{d.device_id}</strong>
                      <span>{nonPhysical ? `${PROVENANCE_BADGE[d.provenance!]?.label ?? "Virtual"} board` : d.verified_hardware ? "Real ESP32, registered" : "Real ESP32"}{leg ? `, ${leg.toLowerCase()}` : ""}</span>
                    </div>
                    <span className={`dvc-state ${online ? "on" : ""}`}><i />{nonPhysical ? "Virtual" : online ? "Online" : "Offline"}</span>
                  </div>
                  <dl className="dvc-facts">
                    <div><dt>Recordings</dt><dd>{recs}</dd></div>
                    <div><dt>Sensors</dt><dd>{d.sensors.length}</dd></div>
                    <div><dt>Rate</dt><dd>{d.sample_rate_hz ? `${num(d.sample_rate_hz, 0)} Hz` : "–"}</dd></div>
                    <div><dt>Firmware</dt><dd>{d.firmware_version ?? "–"}</dd></div>
                  </dl>
                  <p className="dvc-foot">
                    {d.sensors.map((x) => x.capability.replace(/_/g, " ")).join(", ") || "No sensors declared"}. Last seen {dateTime(d.last_seen)}.
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </>
  );
}
