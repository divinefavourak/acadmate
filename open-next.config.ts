import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";
import d1NextTagCache from "@opennextjs/cloudflare/overrides/tag-cache/d1-next-tag-cache";
import doQueue from "@opennextjs/cloudflare/overrides/queue/do-queue";

// Cloudflare Workers build (see wrangler.jsonc). Vercel ignores this file.
//
// - Cached pages (ISR) live in R2, the cache tags that /api/revalidate purges
//   live in D1, and timed refreshes go through a Durable Object queue.
// - Cache interception serves a cached page without starting Next.js, which
//   keeps CPU time per request low (Workers bill CPU time).
const config = defineCloudflareConfig({
  incrementalCache: r2IncrementalCache,
  tagCache: d1NextTagCache,
  queue: doQueue,
  enableCacheInterception: true,
});

export default {
  ...config,
  // Webpack, not Turbopack: the adapter's Turbopack output was missing server
  // chunks on Workers (ChunkLoadError on every page). ACADMATE_TARGET tells
  // next.config.ts this is the Cloudflare build.
  buildCommand: "npx prisma generate && npx next build --webpack",
};
