"use client";

import dynamic from "next/dynamic";
import { useMemo, useRef } from "react";
import { useTheme } from "@/components/ui/Providers";
import { demoMotion, LIBRARY } from "@/lib/exercisePlan";

const KneeScene = dynamic(() => import("@/components/replay/KneeScene"), { ssr: false, loading: () => <div className="kz-fallback" /> });

/** Where the sensors go, on a slowly turning 3D model, next to the three steps. */
export function PlacementGuide() {
  const { theme } = useTheme();
  const time = useRef(0);
  // A slight, steady bend so both straps and the knee are easy to see.
  const legs = useMemo(() => demoMotion({ ...LIBRARY[0], range: [12, 12], legs: "both", period: 4 }, "LEFT"), []);
  return (
    <section className="pg-guide" aria-label="How to put the sensors on">
      <div className="pg-guide-stage">
        <KneeScene legs={legs} timeRef={time} operated={null} theme={theme === "light" ? "light" : "dark"}
          view="three-quarter" autoRotate bloom={false} labels={false} />
        <ul className="pg-guide-keys" aria-hidden="true">
          <li><i className="k1" />Thigh sensor</li>
          <li><i className="k2" />Shin sensor</li>
          <li><i className="k3" />Heel pad</li>
        </ul>
      </div>
      <ol className="pg-guide-steps">
        <li>
          <b>1</b>
          <div>
            <strong>Strap on</strong>
            <span>Thigh sensor a hand&apos;s width above the kneecap, shin sensor a hand&apos;s width below it, both on the front. The pad goes under the heel. One board per leg.</span>
          </div>
        </li>
        <li>
          <b>2</b>
          <div>
            <strong>Plug in and stand still</strong>
            <span>Connect the boards to this laptop by USB, press start, and stand straight for 3 seconds while it calibrates.</span>
          </div>
        </li>
        <li>
          <b>3</b>
          <div>
            <strong>Bend slowly, then end</strong>
            <span>Do the exercise at an easy pace and press End. The test shows up on the Overview, ready to replay in 3D.</span>
          </div>
        </li>
      </ol>
    </section>
  );
}
