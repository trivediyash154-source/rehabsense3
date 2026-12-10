"use client";

import { Suspense } from "react";
import { ExercisePlanView } from "@/components/exercises/ExercisePlanView";
import { Loading } from "@/components/movement/Bits";

export default function ExercisesPage() {
  return (
    <Suspense fallback={<Loading what="the exercises" page />}>
      <ExercisePlanView />
    </Suspense>
  );
}
