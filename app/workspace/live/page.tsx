"use client";

import { Suspense } from "react";
import { WorkspaceHeader, useWorkspace } from "@/components/workspace/WorkspaceShell";
import { LiveLab } from "@/components/workspace/LiveLab";
import { LiveLabModes } from "@/components/movement/LiveLabModes";
import { Loading } from "@/components/movement/Bits";

export default function LivePage() {
  const { session } = useWorkspace();
  return (
    <>
      <WorkspaceHeader
        eyebrow="Live lab"
        title="Replay and watch the knees"
        lede="Replay any recorded test in 3D, play back a stored session on its own clock, or watch a real ESP32 stream live. Each source is labelled and never mixed."
      />
      <Suspense fallback={<Loading what="the live lab" />}>
        <LiveLabModes legacy={<LiveLab session={session} />} />
      </Suspense>
    </>
  );
}
