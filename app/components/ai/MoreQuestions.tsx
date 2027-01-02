"use client";

import { useState } from "react";
import { apiClient } from "@/lib/api/client";
import AiText from "./AiText";
import TroubleNote from "./TroubleNote";
import { leftLabel, troubleOf, useTutor, type Trouble } from "./tutor";

interface Written {
  text: string;
  options: string[];
  answer: number;
  explanation: string;
}

const LETTERS = ["A", "B", "C", "D"];

/** Questions the AI writes for this student. They don't count in results. */
export default function MoreQuestions({ topicId, topicName }: { topicId: string; topicName: string }) {
  const { status, setLeft } = useTutor();
  const [questions, setQuestions] = useState<Written[]>([]);
  const [picked, setPicked] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  if (!status) return null;

  async function write() {
    setBusy(true);
    setTrouble(null);
    try {
      const res = await apiClient<{ questions: Written[]; left: number }>("/api/tutor/questions", { method: "POST", body: JSON.stringify({ topicId }), timeout: 100_000 });
      setQuestions(res.questions);
      setPicked({});
      setLeft(res.left);
    } catch (err) {
      setTrouble(troubleOf(err));
    } finally {
      setBusy(false);
    }
  }

  const done = questions.length > 0 && Object.keys(picked).length === questions.length;
  const right = questions.filter((q, i) => picked[i] === q.answer).length;
  return (
    <section aria-label="Practice questions from the AI" className="rounded-2xl border border-brand-500/25 bg-white/70 dark:bg-slate-900/50 p-4 sm:p-5 space-y-4 text-left">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="font-bold">Quick questions on {topicName}</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">{leftLabel(status)}</p>
      </div>
      <p className="text-sm text-slate-600 dark:text-slate-400">The AI writes up to 6 new questions and checks its own answers. They are not past questions, they can still be wrong, and they don’t count in your results.</p>

      <ol className="space-y-5">
        {questions.map((q, i) => {
          const mine = picked[i];
          const answered = mine !== undefined;
          return (
            <li key={`${i}-${q.text}`} className="space-y-2">
              <div className="font-medium"><AiText text={`**${i + 1}.** ${q.text}`} /></div>
              {q.options.map((o, n) => {
                const look = !answered
                  ? "border-slate-200 dark:border-slate-700 hover:border-brand-500"
                  : n === q.answer
                  ? "border-emerald-400 bg-emerald-50 dark:bg-emerald-900/20"
                  : n === mine
                  ? "border-red-400 bg-red-50 dark:bg-red-900/20"
                  : "border-slate-200 dark:border-slate-700 opacity-70";
                return (
                  <button key={n} type="button" disabled={answered} onClick={() => setPicked((p) => ({ ...p, [i]: n }))} className={`flex min-h-11 w-full items-center gap-3 rounded-xl border px-3 py-1 text-left transition-colors ${look}`}>
                    <span className="w-5 shrink-0 text-center text-xs font-bold">{LETTERS[n]}</span>
                    <span className="min-w-0 flex-1"><AiText text={o} /></span>
                    {answered && (n === q.answer || n === mine) && <span className="shrink-0 text-xs font-semibold">{n === q.answer ? "Correct" : "Your answer"}</span>}
                  </button>
                );
              })}
              {answered && <AiText text={q.explanation} />}
            </li>
          );
        })}
      </ol>
      {done && <p className="font-semibold" role="status">You got {right} of {questions.length} right.</p>}

      {trouble && <TroubleNote trouble={trouble} />}
      {status.left > 0
        ? (questions.length === 0 || done) && (
          <button type="button" onClick={() => void write()} disabled={busy} className="min-h-11 rounded-full bg-brand-600 px-5 py-2 font-semibold text-white hover:bg-brand-500 disabled:opacity-60 transition-colors">
            {busy ? "Writing and checking, up to a minute…" : questions.length > 0 ? "Write new ones" : "Write me questions"}
          </button>
        )
        : !trouble && !status.premium && <TroubleNote trouble={{ text: "You’ve used your free AI questions.", upgrade: true }} />}
    </section>
  );
}
