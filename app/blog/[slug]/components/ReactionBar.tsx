"use client";

import type { ReactionSummary, ReactionType } from "@/features/blog/types";
import { REACTIONS, useReactions } from "./reactions";

/** The post's reactions: four keys like the site's buttons. Your own stays pressed in. */
export function ReactionBar({
  initial,
  save,
}: {
  initial: ReactionSummary | null;
  save: (type: ReactionType | null) => Promise<ReactionSummary>;
}) {
  const { summary, react, error } = useReactions(initial, save);

  return (
    <div>
      <div role="group" aria-label="React to this post" className="mx-auto grid max-w-md grid-cols-4 gap-2 sm:gap-4">
        {REACTIONS.map(({ type, emoji, label }) => {
          const count = summary?.counts[type] ?? 0;
          const mine = summary?.mine === type;
          return (
            <button
              key={type}
              type="button"
              onClick={() => react(type)}
              disabled={!summary}
              aria-pressed={mine}
              aria-label={`${label}, ${count}`}
              className={`keycap keycap-small reaction-key ${mine ? "reaction-key-on" : ""}`}
            >
              <span aria-hidden className="text-2xl leading-none">
                {emoji}
              </span>
              <span aria-hidden className="tabular-nums">
                {count}
              </span>
            </button>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="mt-3 text-center text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
