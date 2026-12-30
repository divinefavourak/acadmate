"use client";

import { useEffect, useState } from "react";
import { getPostReactions, setPostReaction } from "@/features/blog/api";
import type { ReactionSummary } from "@/features/blog/types";
import { ReactionBar } from "./ReactionBar";

/** Loaded in the browser, so the cached page never shows stale counts. */
export function PostReactions({ slug }: { slug: string }) {
  const [summary, setSummary] = useState<ReactionSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getPostReactions(slug)
      .then((data) => {
        if (!cancelled) setSummary(data);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [slug, attempt]);

  return (
    <section aria-labelledby="reactions-heading" className="mt-14 rounded-3xl bg-brand-50 dark:bg-white/[0.05] px-4 pb-6 pt-7">
      <h2 id="reactions-heading" className="mb-5 text-center font-display text-2xl font-bold">
        What did you think?
      </h2>
      {failed ? (
        <p className="text-center text-sm text-slate-600 dark:text-slate-400">
          Couldn’t load reactions.{" "}
          <button
            type="button"
            onClick={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
            className="font-medium text-brand-600 dark:text-brand-400 hover:underline"
          >
            Try again
          </button>
        </p>
      ) : (
        <ReactionBar initial={summary} save={(type) => setPostReaction(slug, type)} />
      )}
    </section>
  );
}
