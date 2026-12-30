import { useState } from "react";
import { ApiError } from "@/lib/api/client";
import type { ReactionSummary, ReactionType } from "@/features/blog/types";

export const REACTIONS: { type: ReactionType; emoji: string; label: string }[] = [
  { type: "LIKE", emoji: "👍", label: "Like" },
  { type: "LOVE", emoji: "❤️", label: "Love" },
  { type: "FIRE", emoji: "🔥", label: "Fire" },
  { type: "INSIGHTFUL", emoji: "💡", label: "Insightful" },
];

/** What shows straight after a click, before the server answers. */
function applyReaction(prev: ReactionSummary, next: ReactionType | null): ReactionSummary {
  const counts = { ...prev.counts };
  if (prev.mine) counts[prev.mine] = Math.max(0, counts[prev.mine] - 1);
  if (next) counts[next] += 1;
  return { counts, mine: next };
}

function errorMessage(err: unknown): string {
  if (!(err instanceof ApiError) || err.status >= 500) return "Couldn’t save your reaction. Try again.";
  if (err.status === 401) return "Your session has ended. Sign in again to change your reaction.";
  if (err.status === 429) return "You’re reacting too fast. Wait a minute and try again.";
  return err.message;
}

/**
 * One reaction per person: another emoji switches it, the same one clears it.
 * `initial` is null while the counts load.
 */
export function useReactions(
  initial: ReactionSummary | null,
  save: (type: ReactionType | null) => Promise<ReactionSummary>,
) {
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
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return { summary, react, error };
}
