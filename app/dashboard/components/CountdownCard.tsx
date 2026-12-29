"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { CalendarDays } from "@/app/components/CalendarDays";
import { display } from "@/app/components/displayFont";
import { apiClient } from "@/lib/api/client";
import { useDaysUntil } from "@/lib/useDaysUntil";
import { formatUtmeDate } from "@/lib/utmeDate";

/**
 * Days to the UTME. The date comes from Admin → Settings; until JAMB announces
 * it (and an admin sets it), and once it has passed, the card doesn't show.
 */
export default function CountdownCard() {
  const [date, setDate] = useState<string | null>(null);

  useEffect(() => {
    apiClient<{ date: string | null }>("/api/settings/utme-date")
      .then((r) => setDate(r.date))
      .catch(() => setDate(null));
  }, []);

  const days = useDaysUntil(date);
  if (!date || days === null || days < 0) return null;

  return (
    <section
      aria-labelledby="countdown-heading"
      className={`${display.variable} flex items-center justify-between gap-4 rounded-2xl bg-[#dcefff] px-5 py-5 text-navy-900 dark:bg-[#17304b] dark:text-white sm:px-7`}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-4">
        {days > 0 && <CalendarDays days={days} className="text-6xl sm:text-7xl" />}
        <div>
          <h2 id="countdown-heading" className="font-display text-2xl font-extrabold leading-tight tracking-tight sm:text-3xl">
            {days === 0 ? "JAMB starts today" : `${days === 1 ? "day" : "days"} to JAMB`}
          </h2>
          <p className="mt-1 text-sm text-slate-700 dark:text-slate-300 sm:text-base">
            {days === 0 ? "All the best in your exam." : `The UTME starts on ${formatUtmeDate(date)}.`}
          </p>
        </div>
      </div>
      <Image src="/3d/timer.webp" alt="" width={440} height={440} unoptimized className="h-auto w-20 shrink-0 self-start sm:w-24 sm:self-center" />
    </section>
  );
}
