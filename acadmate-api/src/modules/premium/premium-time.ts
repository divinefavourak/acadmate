/** Date maths for yearly Premium. No database here, so it's easy to test. */

export const DAY_MS = 24 * 60 * 60 * 1000;

/** The same moment one calendar year later. */
export function oneYearAfter(from: Date): Date {
  const to = new Date(from);
  to.setUTCFullYear(to.getUTCFullYear() + 1);
  return to;
}

/** "1 January 2028", in Nigerian time. */
export function premiumDate(date: Date): string {
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' });
}

export interface PaidStretch {
  premiumFrom: Date | null;
  premiumTo: Date | null;
}

/** How much of a code's time is still unused at `at`. Null if the code has no dates (from before yearly pricing). */
export function unusedMs(code: PaidStretch, at: Date): number | null {
  if (!code.premiumFrom || !code.premiumTo) return null;
  return Math.max(0, code.premiumTo.getTime() - Math.max(at.getTime(), code.premiumFrom.getTime()));
}

/** Which renewal email fits now: 30 or 7 days to go, 0 once ended, null if it's too early. */
export function renewalStage(until: Date, now: Date): 30 | 7 | 0 | null {
  const left = until.getTime() - now.getTime();
  if (left <= 0) return 0;
  if (left <= 7 * DAY_MS) return 7;
  if (left <= 30 * DAY_MS) return 30;
  return null;
}
