"use client";

import { useState } from "react";
import { ApiError } from "@/lib/api/client";
import type { ReactionSummary, ReactionType } from "@/features/blog/types";

const REACTIONS: { type: ReactionType; emoji: string; label: string }[] = [
  { type: "LIKE", emoji: "👍", label: "Like" },
  { type: "LOVE", emoji: "❤️", label: "Love" },
  { type: "FIRE", emoji: "🔥", label: "Fire" },
  { type: "INSIGHTFUL", emoji: "💡", label: "Insightful" },
];

/** What the bar shows straight after a click, before the server answers. */
function applyReaction(prev: ReactionSummary, next: ReactionType | null): ReactionSummary {
  const counts = { ...prev.counts };
  if (prev.mine) counts[prev.mine] = Math.max(0, counts[prev.mine] - 1);
  if (next) counts[next] += 1;
  return { counts, mine: next };
}

/**
 * The four emoji for a post, or for a comment with `compact`. One reaction per
 * person: another emoji switches it, the same one clears it.
 * `initial` is null while the counts load.
 */
export function ReactionBar({
  initial,
  save,
  label,
  compact = false,
}: {
  initial: ReactionSummary | null;
  save: (type: ReactionType | null) => Promise<ReactionSummary>;
  label: string;
  compact?: boolean;
}) {
  const [changed, setChanged] = useState<ReactionSummary | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const summary = changed ?? initial;

  async function react(type: ReactionType) {
    if (!summary || saving) return;
    const next = summary.mine === type ? null : type;
    setSaving(true);
    setError("");
    setChanged(applyReaction(summary, next));
    try {
      setChanged(await save(next));
    } catch (err) {
      setChanged(summary);
      if (err instanceof ApiError && err.status === 401) {
        setError("Your session has ended. Sign in again to change your reaction.");
      } else if (err instanceof ApiError && err.status === 429) {
        setError("You’re reacting too fast. Wait a minute and try again.");
      } else {
        setError(err instanceof ApiError && err.status < 500 ? err.message : "Couldn’t save your reaction. Try again.");
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <div role="group" aria-label={label} className="flex flex-wrap gap-2">
        {REACTIONS.map(({ type, emoji, label: name }) => {
          const count = summary?.counts[type] ?? 0;
          const mine = summary?.mine === type;
          return (
            <button
              key={type}
              type="button"
              onClick={() => react(type)}
              disabled={!summary}
              aria-pressed={mine}
              aria-label={`${name}, ${count}`}
              title={name}
              className={`inline-flex items-center gap-1.5 rounded-full border font-medium tabular-nums transition-colors disabled:opacity-60 ${
                compact ? "px-2 py-0.5 text-xs" : "px-3.5 py-1.5 text-sm"
              } ${
                mine
                  ? "border-brand-500/50 bg-brand-500/15 text-brand-700 dark:text-brand-300"
                  : "border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5"
              }`}
            >
              <span aria-hidden>{emoji}</span>
              {(count > 0 || !compact) && <span aria-hidden>{count}</span>}
            </button>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-500">
          {error}
        </p>
      )}
    </div>
  );
}
