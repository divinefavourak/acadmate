"use client";

import { CalendarDays } from "@/app/components/CalendarDays";
import { Object3D } from "@/app/components/three/StageProvider";
import { useDaysUntil } from "@/lib/useDaysUntil";
import { formatUtmeDate } from "@/lib/utmeDate";

export interface JambDate {
  /** "YYYY-MM-DD" in Lagos, set in Admin → Settings. */
  date: string;
  /** Days left when the server rendered the page. */
  days: number;
}

const unit = (days: number) => (days === 1 ? "day" : "days");

/** The count beside the headline, so it is on the first screen of a phone too. */
export function CountdownTag({ date, days: serverDays }: JambDate) {
  const days = useDaysUntil(date, serverDays);
  if (days === null || days < 0) return null;
  return (
    <a
      href="#countdown"
      className="mb-6 inline-block -rotate-2 rounded-lg bg-[#feb12c] px-4 py-1.5 font-display text-xl font-extrabold text-navy-900 shadow-[0_4px_0_#b9760a] focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-white"
    >
      {days === 0 ? "JAMB starts today" : `${days} ${unit(days)} to JAMB`}
    </a>
  );
}

/** The days left, one tear-off calendar page per digit. */
export function JambCountdown({ date, days: serverDays, className }: JambDate & { className: string }) {
  const days = useDaysUntil(date, serverDays);
  if (days === null || days < 0) return null;
  return (
    <section
      id="countdown"
      data-ink="#0874d4"
      aria-labelledby="countdown-heading"
      className="perforated relative scroll-mt-16 overflow-hidden bg-[#dcefff] pb-20 pt-24 text-navy-900 md:pb-24 md:pt-28"
      style={{ "--above": "var(--color-brand-600)" } as React.CSSProperties}
    >
      <div className={`${className} flex items-center justify-between gap-10`}>
        <div>
          <h2
            id="countdown-heading"
            className="flex flex-wrap items-center gap-x-6 gap-y-6 font-display text-[clamp(2.9rem,7.2vw,6rem)] font-extrabold leading-[0.93] tracking-[-0.035em]"
          >
            {days === 0 ? (
              <span data-draw="under">JAMB starts today.</span>
            ) : (
              <>
                <CalendarDays days={days} className="text-[clamp(6rem,15vw,11rem)]" />
                <span>
                  {unit(days)}
                  <br />
                  <span data-draw="under" className="whitespace-nowrap">
                    to JAMB.
                  </span>
                </span>
              </>
            )}
          </h2>
          <p className="mt-12 text-xl leading-snug">The UTME starts on {formatUtmeDate(date)}.</p>
        </div>
        {/* Beside the calendar pages on a phone, at the end of the row on wider screens. */}
        <Object3D name="timer" className={`absolute right-6 top-4 w-24 cursor-pointer sm:static sm:w-32 lg:w-52 ${days > 99 ? "max-sm:hidden" : ""}`} />
      </div>
    </section>
  );
}
