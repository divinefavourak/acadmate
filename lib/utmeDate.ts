export const DAY_MS = 86_400_000;
/** Lagos is UTC+1 all year. */
export const LAGOS_MS = 3_600_000;

/** Whole days from today (Lagos) to the given Lagos date, "YYYY-MM-DD". Negative once it has passed. */
export function daysUntil(date: string) {
  const lagosToday = new Date(Date.now() + LAGOS_MS).toISOString().slice(0, 10);
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${lagosToday}T00:00:00Z`)) / DAY_MS);
}

/** "Monday, 15 March 2027" */
export function formatUtmeDate(date: string) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Africa/Lagos",
  });
}
