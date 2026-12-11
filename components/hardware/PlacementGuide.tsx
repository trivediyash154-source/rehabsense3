"use client";

import dynamic from "next/dynamic";
import { useTheme } from "@/components/ui/Providers";
import { Prov } from "@/components/ui/Prov";

const SensorRig = dynamic(() => import("@/components/viz/SensorRig"), { ssr: false, loading: () => <div className="kz-fallback" /> });

/** Where the sensors go, on a slowly turning 3D model, next to the three steps. */
export function PlacementGuide() {
  const { theme } = useTheme();
  return (
    <section className="pg-guide" aria-label="How to put the sensors on">
      <div className="pg-guide-stage">
        <SensorRig theme={theme === "light" ? "light" : "dark"} />
        <div className="pg-guide-tag"><Prov k="illustrative" label="Illustration: how the knee angle is derived" /></div>
        <ul className="pg-guide-keys" aria-hidden="true">
          <li><i className="k1" />Thigh IMU</li>
          <li><i className="k2" />Shank IMU</li>
          <li><i className="k3" />Heel FSR</li>
          <li><i className="kx" />x</li>
          <li><i className="ky" />y</li>
          <li><i className="kz" />z</li>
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
