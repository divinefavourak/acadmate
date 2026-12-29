"use client";

import { useCallback, useSyncExternalStore } from "react";
import { DAY_MS, LAGOS_MS, daysUntil } from "@/lib/utmeDate";

/** Calls back just after every Lagos midnight. */
function onLagosMidnight(callback: () => void) {
  let timer = 0;
  const schedule = () => {
    timer = window.setTimeout(() => {
      callback();
      schedule();
    }, DAY_MS - ((Date.now() + LAGOS_MS) % DAY_MS) + 1_000);
  };
  schedule();
  return () => window.clearTimeout(timer);
}

/**
 * Days to `date`, kept right on a page left open overnight. `serverDays` is the
 * count in the server's HTML, which may be cached from before midnight.
 */
export function useDaysUntil(date: string | null, serverDays: number | null = null) {
  const read = useCallback(() => (date ? daysUntil(date) : null), [date]);
  return useSyncExternalStore(onLagosMidnight, read, () => serverDays);
}
