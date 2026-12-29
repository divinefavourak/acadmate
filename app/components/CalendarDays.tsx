import "./calendar.css";

/** A number of days as tear-off calendar pages, one per digit. Size it with a font-size class. */
export function CalendarDays({ days, className = "" }: { days: number; className?: string }) {
  return (
    <>
      <span className="sr-only">{days} </span>
      <span aria-hidden className={`calendar-pages ${className}`}>
        {[...String(days)].map((digit, i) => (
          <span key={i}>{digit}</span>
        ))}
      </span>
    </>
  );
}
