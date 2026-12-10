"use client";

import { WorkspaceHeader, useWorkspace } from "@/components/workspace/WorkspaceShell";
import { DeviceExplorer } from "@/components/workspace/DeviceExplorer";
import { SensorConstellation } from "@/components/workspace/SensorConstellation";
import { DeviceProvenanceView } from "@/components/movement/DeviceProvenanceView";
import { useData } from "@/lib/api/DataProvider";

export default function DevicesPage() {
  const { session } = useWorkspace();
  const { sessions, authenticated } = useData();
  return (
    <>
      <WorkspaceHeader
        eyebrow="Devices"
        title="The boards, and what is inside them"
        lede="Every board that has sent data, where a recording can come from, and an exploded view of one knee module: one ESP32, two motion sensors and a heel pad per leg."
        stats={[
          { label: "Boards", value: "One per leg" },
          { label: "Sensors per board", value: "2 motion, 1 heel", tone: "violet" },
        ]}
      />
      {authenticated && <DeviceProvenanceView />}
      <DeviceExplorer />

      <section className="dv-future">
        <span className="eyebrow">Future device capabilities</span>
        <ul>
          <li>Battery health per node <em>future</em></li>
          <li>Firmware version and update <em>future</em></li>
          <li>Calibration centre <em>future</em></li>
          <li>Per-sensor diagnostics <em>future</em></li>
        </ul>
        <p className="fine-print">
          Placeholders for planned capability. No hardware is connected and none of these
          perform an action.
        </p>
      </section>

      {/* Drawn from a recorded knee-angle session; never from a placeholder. */}
      {sessions.length > 0 && <SensorConstellation session={session} />}
    </>
  );
}
