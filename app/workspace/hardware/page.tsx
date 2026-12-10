"use client";

import { WorkspaceHeader, useWorkspace } from "@/components/workspace/WorkspaceShell";
import { HardwareLab } from "@/components/hardware/HardwareLab";
import { SyntheticPipelinePanel } from "@/components/movement/SyntheticPipelinePanel";
import { useData } from "@/lib/api/DataProvider";

export default function HardwarePage() {
  const { authenticated } = useData();
  const { role } = useWorkspace();
  return (
    <>
      <WorkspaceHeader
        eyebrow="Hardware"
        title="Record a test with the sensors"
        lede="Each leg gets one small board: an ESP32 with a shin sensor, a thigh sensor and a heel pad. Plug the boards into this laptop by USB (or use Wi-Fi), then follow the three steps."
      />
      <HardwareLab />
      {authenticated && role === "physio" && <SyntheticPipelinePanel />}
    </>
  );
}
