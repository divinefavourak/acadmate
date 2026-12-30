"use client";

import { useState } from "react";
import type { ReactionSummary, ReactionType } from "@/features/blog/types";
import { REACTIONS, useReactions } from "./reactions";

/** A comment's reactions: only the ones people used, and a button to add yours. */
export function CommentReactions({
  initial,
  save,
}: {
  initial: ReactionSummary;
  save: (type: ReactionType | null) => Promise<ReactionSummary>;
}) {
  const { summary, react, error } = useReactions(initial, save);
  const [picking, setPicking] = useState(false);
  const shown = REACTIONS.filter(({ type }) => picking || (summary?.counts[type] ?? 0) > 0);

  return (
    <>
      <div role="group" aria-label="React to this comment" className="flex flex-wrap items-center gap-1.5">
        {shown.map(({ type, emoji, label }) => {
          const count = summary?.counts[type] ?? 0;
          const mine = summary?.mine === type;
          return (
            <button
              key={type}
              type="button"
              onClick={() => {
                setPicking(false);
                void react(type);
              }}
              aria-pressed={mine}
              aria-label={`${label}, ${count}`}
              title={label}
              className={`inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-full px-2 text-sm font-semibold tabular-nums transition-[background-color,transform] hover:-translate-y-0.5 motion-reduce:transform-none ${
                mine
                  ? "bg-brand-600 text-white"
                  : "bg-brand-50 text-brand-800 hover:bg-brand-100 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/15"
              }`}
            >
              <span aria-hidden>{emoji}</span>
              {count > 0 && <span aria-hidden>{count}</span>}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setPicking((open) => !open)}
          aria-expanded={picking}
          aria-label={picking ? "Close reactions" : "Add a reaction"}
          title={picking ? "Close" : "Add a reaction"}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-brand-700 dark:hover:text-brand-300 transition-colors"
        >
          {picking ? (
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden><path d="M18 6 6 18M6 6l12 12"/></svg>
          ) : (
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M20.5 11.5A8.5 8.5 0 1 1 12.5 3.5"/><path d="M8.5 14s1.2 2 3.5 2 3.5-2 3.5-2"/><path d="M9 9.5h.01M15 9.5h.01M19 2v6M16 5h6"/></svg>
          )}
        </button>
      </div>
      {error && (
        <p role="alert" className="basis-full text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </>
  );
}
