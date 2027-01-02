"use client";

import { useEffect, useState } from "react";
import Loader from "@/app/components/Loader";
import { apiClient, ApiError } from "@/lib/api/client";

interface Limits {
  freeTotal: number;
  premiumPerDay: number;
  monthlyCapUsd: number;
}
interface AiTutor extends Limits {
  enabled: boolean;
  /** Whether the server has an OpenRouter key. */
  ready: boolean;
  spentUsd: number;
  questions: number;
}

const ENDPOINT = "/api/admin/settings/ai-tutor";
const FIELDS: { key: keyof Limits; label: string; min: number; max: number }[] = [
  { key: "freeTotal", label: "Free students, in total", min: 0, max: 200 },
  { key: "premiumPerDay", label: "Premium students, each day", min: 1, max: 200 },
  { key: "monthlyCapUsd", label: "Most to spend in a month ($)", min: 1, max: 1000 },
];

/** The AI study helper: on or off, how much each student gets, and what it costs. */
export default function AiTutorCard() {
  const [ai, setAi] = useState<AiTutor | null>(null);
  const [input, setInput] = useState<Record<keyof Limits, string>>({ freeTotal: "", premiumPerDay: "", monthlyCapUsd: "" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const show = (a: AiTutor) => {
    setAi(a);
    setInput({ freeTotal: String(a.freeTotal), premiumPerDay: String(a.premiumPerDay), monthlyCapUsd: String(a.monthlyCapUsd) });
  };
  useEffect(() => {
    apiClient<AiTutor>(ENDPOINT).then(show, () => setMessage({ ok: false, text: "Couldn’t load the AI settings." }));
  }, []);

  async function save(change: Partial<AiTutor>) {
    setBusy(true);
    setMessage(null);
    try {
      show(await apiClient<AiTutor>(ENDPOINT, { method: "PATCH", body: JSON.stringify(change) }));
      setMessage({ ok: true, text: "Saved." });
    } catch (err) {
      setMessage({ ok: false, text: err instanceof ApiError ? err.message : "Couldn’t save. Try again." });
    } finally {
      setBusy(false);
    }
  }

  const valid = FIELDS.every(({ key, min, max }) => input[key] !== "" && Number.isInteger(Number(input[key])) && Number(input[key]) >= min && Number(input[key]) <= max);
  const changed = ai && FIELDS.some(({ key }) => Number(input[key]) !== ai[key]);

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-2xl font-bold tracking-tight mb-2">AI study helper</h2>
        <p className="text-slate-500 dark:text-slate-400">
          Answers questions about notes, explains mistakes, plans what to study and writes practice questions.
          You pay for every answer. It is never available to a student with an exam in progress.
        </p>
      </div>

      {ai && (
        <div className="glass-panel p-5 rounded-2xl space-y-5">
          <div className="flex items-start gap-4">
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold text-lg">Let students use the AI</h3>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {!ai.ready ? "The server has no OpenRouter key yet, so students don’t see it." : !ai.enabled ? "Off." : ai.spentUsd >= ai.monthlyCapUsd ? "Paused until next month: the spending limit is reached." : "On."}
              </p>
            </div>
            <button
              role="switch"
              aria-checked={ai.enabled}
              aria-label="Let students use the AI"
              disabled={busy}
              onClick={() => void save({ enabled: !ai.enabled })}
              className={`relative shrink-0 mt-1 h-7 w-12 rounded-full transition-colors disabled:opacity-60 ${ai.enabled ? "bg-brand-600" : "bg-slate-300 dark:bg-slate-700"}`}
            >
              <span className={`absolute top-1 left-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${ai.enabled ? "translate-x-5" : "translate-x-0"}`} />
            </button>
          </div>

          <p className="text-sm">This month: <b>${ai.spentUsd.toFixed(2)}</b> spent on {ai.questions} {ai.questions === 1 ? "answer" : "answers"}.</p>

          <form
            className="grid gap-3 sm:grid-cols-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (valid) void save({ freeTotal: Number(input.freeTotal), premiumPerDay: Number(input.premiumPerDay), monthlyCapUsd: Number(input.monthlyCapUsd) });
            }}
          >
            {FIELDS.map(({ key, label, min, max }) => (
              <label key={key} className="block">
                <span className="block text-sm font-medium mb-1">{label}</span>
                <input
                  type="number"
                  min={min}
                  max={max}
                  value={input[key]}
                  onChange={(e) => setInput((v) => ({ ...v, [key]: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg bg-white/60 dark:bg-black/30 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500/50"
                />
              </label>
            ))}
            <button type="submit" disabled={busy || !valid || !changed} className="px-4 py-2 rounded-lg bg-brand-600 text-white font-semibold disabled:opacity-50 sm:w-fit">
              {busy ? "Saving…" : "Save"}
            </button>
          </form>
        </div>
      )}
      {message ? <p className={`text-sm ${message.ok ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>{message.text}</p> : !ai && <Loader className="py-4" />}
    </section>
  );
}
