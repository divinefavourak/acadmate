"use client";

import { useId, useState } from "react";
import { apiClient } from "@/lib/api/client";
import AiText from "./AiText";
import TroubleNote from "./TroubleNote";
import { leftLabel, troubleOf, useTutor, type AskAbout, type Trouble } from "./tutor";

interface Turn {
  role: "user" | "assistant";
  content: string;
}

const MAX_QUESTION = 1000;
// What the API takes: an odd number, so it starts and ends with the student.
const MAX_TURNS = 11;

interface Props {
  about: AskAbout;
  title: string;
  /** Questions to ask with one tap. */
  starters: string[];
  className?: string;
}

/** A short conversation about what is on the page. Shows nothing when the AI is off. */
export default function AskAi({ about, title, starters, className = "" }: Props) {
  const { status, setLeft } = useTutor();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [asking, setAsking] = useState("");
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const inputId = useId();
  if (!status) return null;

  async function ask(question: string) {
    const content = question.trim();
    if (!content || asking) return;
    const next: Turn[] = [...turns, { role: "user", content }];
    setAsking(content);
    setTrouble(null);
    setInput("");
    try {
      const messages = next.slice(-MAX_TURNS).map((t) => ({ ...t, content: t.content.slice(0, 6000) }));
      const answer = await apiClient<{ text: string; left: number }>("/api/tutor/ask", { method: "POST", body: JSON.stringify({ ...about, messages }), timeout: 60_000 });
      setTurns([...next, { role: "assistant", content: answer.text }]);
      setLeft(answer.left);
    } catch (err) {
      setTrouble(troubleOf(err));
      setInput(content);
    } finally {
      setAsking("");
    }
  }

  const none = status.left === 0;
  return (
    <section aria-label={title} className={`rounded-2xl border border-brand-500/25 bg-white/70 dark:bg-slate-900/50 p-4 sm:p-5 space-y-4 ${className}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="font-bold">{title}</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">{leftLabel(status)}</p>
      </div>

      {(turns.length > 0 || asking) && (
        <div className="space-y-3" aria-live="polite">
          {[...turns, ...(asking ? [{ role: "user" as const, content: asking }] : [])].map((t, i) =>
            t.role === "user" ? (
              <p key={i} className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-brand-600 px-4 py-2 text-sm text-white whitespace-pre-wrap break-words">{t.content}</p>
            ) : (
              <AiText key={i} text={t.content} />
            ),
          )}
          {asking && <p className="text-sm text-slate-500 dark:text-slate-400 animate-pulse">Thinking…</p>}
        </div>
      )}

      {trouble && <TroubleNote trouble={trouble} />}
      {none && !trouble && !status.premium && <TroubleNote trouble={{ text: "You’ve used your free AI questions.", upgrade: true }} />}

      {!none && !asking && turns.length === 0 && (
        <div className="flex flex-wrap gap-2">
          {starters.map((s) => (
            <button key={s} type="button" onClick={() => void ask(s)} className="min-h-11 rounded-full border border-brand-500/40 px-4 py-2 text-left text-sm font-medium text-brand-700 dark:text-brand-300 hover:bg-brand-50 dark:hover:bg-brand-900/30 transition-colors">
              {s}
            </button>
          ))}
        </div>
      )}

      {!none && (
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void ask(input); }}>
          <label htmlFor={inputId} className="sr-only">Your question</label>
          <textarea
            id={inputId}
            value={input}
            rows={1}
            maxLength={MAX_QUESTION}
            placeholder={turns.length > 0 ? "Ask a follow-up" : "Or type your own question"}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(input); } }}
            className="min-h-11 min-w-0 flex-1 resize-none rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-4 py-2.5 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/50 [field-sizing:content]"
          />
          <button type="submit" disabled={!input.trim() || !!asking} className="min-h-11 rounded-full bg-brand-600 px-5 font-semibold text-white hover:bg-brand-500 disabled:opacity-50 transition-colors">Ask</button>
        </form>
      )}
      <p className="text-xs text-slate-500 dark:text-slate-400">This is an AI and it can be wrong. Check anything important, and don’t share personal details.</p>
    </section>
  );
}
