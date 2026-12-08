"use client";

import { useEffect, useId, useRef, useState } from "react";
import MathText from "@/app/components/MathText";
import type { SplitPassage } from "@/lib/passage";

/**
 * The passage for a comprehension question, kept apart from the question so a
 * student on a phone never scrolls away from the options to reread it:
 *
 * - a card above the question: the instruction, a two-line preview and Read;
 * - on phones, a floating Passage button that stays in reach while answering;
 * - both open the whole passage in a sheet over the question (bottom sheet on
 *   phones, side panel on wider screens).
 *
 * `sameAs` names the question that showed this passage last, so a run of
 * questions on one passage reads as one exercise.
 */
export default function PassageReader({
  split,
  sameAs,
  tone = "dark",
}: {
  split: SplitPassage;
  sameAs?: number | null;
  /** "dark" sits on the CBT's coloured question panel; "light" on a plain card. */
  tone?: "dark" | "light";
}) {
  const [open, setOpen] = useState(false);

  const card =
    tone === "dark"
      ? "bg-white/10 border-white/20 text-white"
      : "bg-white dark:bg-slate-900 border-black/10 dark:border-white/10 text-slate-800 dark:text-slate-100";
  const muted = tone === "dark" ? "text-brand-100/80" : "text-slate-500 dark:text-slate-400";

  return (
    <>
      <div className={`mb-4 rounded-xl border p-3.5 ${card}`}>
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs font-semibold uppercase tracking-wide">
            Passage
            {sameAs ? <span className={`ml-2 normal-case tracking-normal font-medium ${muted}`}>same as question {sameAs}</span> : null}
          </p>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="shrink-0 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-brand-700 shadow-sm hover:bg-brand-50"
          >
            Read
          </button>
        </div>
        <p className={`mt-1.5 text-sm ${muted}`}>{split.intro}</p>
        <p className="mt-1.5 text-sm leading-relaxed line-clamp-2">{split.passage}</p>
      </div>

      {/* Phones: the passage one tap away from anywhere on the question. */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="lg:hidden fixed right-4 bottom-28 z-30 flex items-center gap-2 rounded-full bg-amber-400 px-4 py-3 text-sm font-semibold text-slate-900 shadow-lg shadow-black/20"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M2 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H2z" />
          <path d="M22 4h-7a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h8z" />
        </svg>
        Passage
      </button>

      {open && <PassageSheet split={split} onClose={() => setOpen(false)} />}
    </>
  );
}

function PassageSheet({ split, onClose }: { split: SplitPassage; onClose: () => void }) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <button type="button" aria-label="Close passage" onClick={onClose} className="absolute inset-0 bg-black/50" />
      <div className="absolute inset-x-0 bottom-0 max-h-[85dvh] lg:inset-y-0 lg:left-auto lg:right-0 lg:max-h-none lg:w-[30rem] flex flex-col rounded-t-2xl lg:rounded-none bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 shadow-2xl">
        <div className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700 lg:hidden" aria-hidden />
        <div className="flex items-center justify-between gap-3 border-b border-black/5 dark:border-white/10 px-5 py-3">
          <h2 id={titleId} className="font-semibold">Passage</h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="rounded-lg px-3 py-1.5 text-sm font-medium text-brand-700 dark:text-brand-300 hover:bg-brand-50 dark:hover:bg-white/5"
          >
            Back to question
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">
          <p className="text-sm text-slate-500 dark:text-slate-400">{split.intro}</p>
          <div className="mt-3 whitespace-pre-line text-[15px] leading-7">
            <MathText text={split.passage} />
          </div>
        </div>
      </div>
    </div>
  );
}
