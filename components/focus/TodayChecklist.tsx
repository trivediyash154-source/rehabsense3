"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Check, Play } from "lucide-react";
import { useApi } from "@/lib/api/movement";
import { useData } from "@/lib/api/DataProvider";
import { pickPatientRecordings, replayApi } from "@/lib/api/replay";
import { GOAL_LABEL, metricsFrom, planFrom } from "@/lib/exercisePlan";

const todayKey = () => new Date().toISOString().slice(0, 10);

/**
 * Today's exercises, picked from the latest recorded test, as a list to tick
 * off. Ticks are kept in this browser only (a light convenience, per day).
 */
export function TodayChecklist() {
  const { patient } = useData();
  const list = useApi(() => replayApi.recordings(null), []);
  const rec = pickPatientRecordings(list.data?.items ?? [], patient?.id)[0] ?? null;
  const plan = useMemo(() => (rec ? planFrom(metricsFrom(rec)) : null), [rec]);
  const key = `rehabsense-today-${patient?.id ?? 0}-${todayKey()}`;
  const [done, setDone] = useState<string[]>([]);

  useEffect(() => {
    try {
      setDone(JSON.parse(localStorage.getItem(key) ?? "[]"));
    } catch {
      setDone([]);
    }
  }, [key]);

  const toggle = (id: string) => {
    const next = done.includes(id) ? done.filter((d) => d !== id) : [...done, id];
    setDone(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* storage unavailable: ticks last until the page closes */
    }
  };

  if (!plan) return null;
  const items = plan.doList.slice(0, 4);
  const count = items.filter((i) => done.includes(i.exercise.id)).length;
  return (
    <section className="tc">
      <header>
        <div>
          <span className="eyebrow">Today&apos;s exercises</span>
          <h3>{plan.stage.title}</h3>
          <p>Picked from the latest test. Tick each one when it is done, or let a guided session tick them for you.</p>
          <Link href={`/workspace/exercises?rec=${rec!.id}&guided=1`} className="button tc-start">
            <Play size={15} aria-hidden="true" /> Start guided session
          </Link>
        </div>
        <div className="tc-count" aria-label={`${count} of ${items.length} done`}>
          <strong>{count}/{items.length}</strong>
          <span>done</span>
          <i style={{ width: `${(count / Math.max(1, items.length)) * 100}%` }} />
        </div>
      </header>
      <ul>
        {items.map(({ exercise }) => {
          const on = done.includes(exercise.id);
          return (
            <li key={exercise.id} className={on ? "is-done" : ""}>
              <button type="button" className="tc-tick" onClick={() => toggle(exercise.id)} aria-pressed={on}
                aria-label={`${exercise.name} ${on ? "done" : "not done"}`}>
                {on && <Check size={16} aria-hidden="true" />}
              </button>
              <div>
                <strong>{exercise.name}</strong>
                <span>{exercise.dose}</span>
              </div>
              <span className={`ns-goal g-${exercise.goal}`}>{GOAL_LABEL[exercise.goal]}</span>
              <Link href={`/workspace/exercises?rec=${rec!.id}`} className="tc-video" aria-label={`Video for ${exercise.name}`}>
                <Play size={14} aria-hidden="true" /> Video
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
