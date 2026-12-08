"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiClient } from "@/lib/api/client";
import type { ContinueTopic } from "@/app/study/types";

/**
 * The study topic the student was last reading (GET /api/study/continue),
 * with how far through it they are and what is left. Hidden when they have
 * not opened a lesson yet, or the request fails: the dashboard has other
 * things to say, and an empty study card would only nag.
 */
export default function ContinueLearningCard() {
  const [topic, setTopic] = useState<ContinueTopic | null>(null);

  useEffect(() => {
    let alive = true;
    apiClient<{ topic: ContinueTopic | null }>("/api/study/continue")
      .then((r) => {
        if (alive) setTopic(r.topic);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (!topic || topic.totalNotes === 0) return null;

  // The API only sends a topic with sections still unread, so left >= 1.
  const left = topic.totalNotes - topic.readNotes;
  const percent = Math.round((topic.readNotes / topic.totalNotes) * 100);
  const pacing =
    left === 1
      ? "One section left: you can finish this topic today."
      : `${left} sections left. One a day finishes it in ${left} days.`;

  return (
    <Link
      href={`/study/topic/${topic.id}`}
      className="group glass-panel rounded-2xl p-5 sm:p-6 flex items-center gap-4 hover:border-brand-400/60 transition-colors"
    >
      <ProgressRing percent={percent} />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-600 dark:text-brand-400">
          Continue learning
        </p>
        <p className="mt-0.5 font-bold truncate">{topic.name}</p>
        <p className="text-sm text-slate-500 dark:text-slate-400 truncate">
          {topic.subject.name} · {topic.readNotes} of {topic.totalNotes} sections read
        </p>
        <p className="mt-1.5 text-sm text-slate-700 dark:text-slate-300">{pacing}</p>
      </div>
      <span
        aria-hidden
        className="hidden sm:flex shrink-0 h-10 w-10 items-center justify-center rounded-full bg-brand-600 text-white transition-transform group-hover:translate-x-0.5"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12h14M13 6l6 6-6 6" />
        </svg>
      </span>
    </Link>
  );
}

function ProgressRing({ percent }: { percent: number }) {
  const r = 22;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative h-14 w-14 shrink-0" role="img" aria-label={`${percent}% read`}>
      <svg viewBox="0 0 56 56" className="h-14 w-14 -rotate-90">
        <circle cx="28" cy="28" r={r} fill="none" strokeWidth="6" className="stroke-slate-200 dark:stroke-slate-700" />
        <circle
          cx="28"
          cy="28"
          r={r}
          fill="none"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - percent / 100)}
          className="stroke-brand-600 dark:stroke-brand-400"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-xs font-bold tabular-nums">{percent}%</span>
    </div>
  );
}
