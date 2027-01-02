"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { PlanningJobs } from "../lib/planning-jobs";

export function usePlannerJob(key: string, active: boolean, current: () => boolean) {
  const worker = useRef<PlanningJobs | null>(null);
  const version = useRef(0);
  const live = useRef({ key, active, current });
  const [state, setState] = useState<{ key: string; busy: boolean; message: string; error: boolean } | null>(null);

  useLayoutEffect(() => {
    const changed = live.current.key !== key || live.current.active !== active;
    live.current = { key, active, current };
    if (changed) worker.current?.cancel();
  }, [active, current, key]);
  useLayoutEffect(() => () => { version.current++; worker.current?.cancel(); }, []);

  // Key changes hide stale output at render, before worker cleanup can run.
  if (state && state.key !== key) setState(null);
  const visible = state?.key === key ? state : null;
  function status(message: string, error = false) { setState({ key, busy: false, message, error }); }
  function cancel(message = "Calculation cancelled. Inputs retained; calculate again when ready.") {
    version.current++;
    worker.current?.cancel();
    status(message);
  }
  function run<T>(submit: (jobs: PlanningJobs, fresh: () => boolean) => Promise<T>, publish: (result: T) => void) {
    if (!live.current.active || live.current.key !== key || !live.current.current()) {
      status("Forecast inputs expired. Nothing was calculated.", true);
      return;
    }
    const id = ++version.current;
    const jobs = worker.current ??= new PlanningJobs();
    const stillFresh = () => id === version.current && live.current.active && live.current.key === key && live.current.current();
    setState({ key, busy: true, message: "Calculating locally…", error: false });
    void (async () => {
      try {
        const answer = await submit(jobs, stillFresh);
        if (id !== version.current) return;
        if (!stillFresh()) {
          status("Stale calculation discarded. Inputs retained.", true);
          return;
        }
        publish(answer);
        status("Calculation finished.");
      } catch (e) {
        if (id !== version.current) return;
        const reason = e instanceof Error ? e.message : "Planning worker failed.";
        status(reason.includes("cancelled") ? "Calculation cancelled. Inputs retained." : reason + " Inputs retained; retry.", !reason.includes("cancelled"));
      }
    })();
  }

  return { run, cancel, busy: visible?.busy ?? false, message: visible?.message ?? "", error: visible?.error ?? false };
}
