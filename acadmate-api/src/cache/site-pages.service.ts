import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';

/** Quiet time after the last change before the site is told: an import or a run of edits becomes one purge. */
export const PURGE_DELAY_MS = 60_000;
/** Steady editing can't hold a purge back longer than this. */
export const PURGE_MAX_WAIT_MS = 5 * 60_000;
const REQUEST_TIMEOUT_MS = 15_000;

/**
 * Tells the website to drop its cached past-question pages after questions or subjects change.
 *
 * The site caches question and year pages for 30 days (PQ_REVALIDATE in the frontend's
 * lib/pastQuestions.ts), so without this an edit only shows up when that runs out. The site's
 * POST /api/revalidate clears all of them at once; they re-render as they are next visited.
 *
 * Settings:
 *   REVALIDATE_SECRET    the site's secret for that endpoint. Unset: purging is off.
 *   SITE_REVALIDATE_URL  the endpoint. Defaults to FRONTEND_URL + /api/revalidate.
 *
 * Never throws and never delays the admin request: a purge that fails is logged, and the pages
 * then refresh on their own schedule.
 */
@Injectable()
export class SitePagesService implements OnModuleDestroy {
  private readonly logger = new Logger(SitePagesService.name);
  private timer: NodeJS.Timeout | null = null;
  private firstPendingAt: number | null = null;

  /** Call after anything that changes a public past-question page. */
  changed(): void {
    if (!this.endpoint()) return;
    const now = Date.now();
    this.firstPendingAt ??= now;
    if (this.timer) clearTimeout(this.timer);
    const delay = Math.max(0, Math.min(PURGE_DELAY_MS, this.firstPendingAt + PURGE_MAX_WAIT_MS - now));
    this.timer = setTimeout(() => void this.flush(), delay);
    this.timer.unref?.(); // a pending purge mustn't keep the process alive; shutdown flushes it below
  }

  /** On shutdown (a deploy), send a pending purge now rather than lose it. */
  async onModuleDestroy() {
    if (this.timer) await this.flush();
  }

  /** Sends the purge. Exposed for tests. */
  async flush(): Promise<boolean> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.firstPendingAt = null;

    const target = this.endpoint();
    if (!target) return false;
    try {
      const res = await fetch(target.url, {
        method: 'POST',
        headers: { authorization: `Bearer ${target.secret}` },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!res.ok) {
        this.logger.warn(`Site page purge refused: ${res.status} from ${target.url}`);
        return false;
      }
      this.logger.log('Site past-question pages purged');
      return true;
    } catch (err) {
      this.logger.warn(`Site page purge failed: ${(err as Error).message}`);
      return false;
    }
  }

  private endpoint(): { url: string; secret: string } | null {
    const secret = process.env.REVALIDATE_SECRET;
    const site = process.env.FRONTEND_URL?.replace(/\/+$/, '');
    const url = process.env.SITE_REVALIDATE_URL || (site ? `${site}/api/revalidate` : '');
    return secret && url ? { url, secret } : null;
  }
}
