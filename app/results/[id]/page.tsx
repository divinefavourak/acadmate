"use client";

import { useEffect, useState, use } from "react";
import Link from "next/link";
import AskAi from "@/app/components/ai/AskAi";
import MathText from "@/app/components/MathText";
import { useRouter, useSearchParams } from "next/navigation";
import { apiClient, ApiError } from "@/lib/api/client";
import ShareScoreButton from "@/app/components/ShareScoreButton";
import Loader from "@/app/components/Loader";
import { modeLabel } from "@/lib/examModes";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Option {
  id: string;
  label: string;
  text: string;
  isCorrect: boolean;
}

interface QuestionAnswer {
  questionId: string;
  optionId: string | null;
  isCorrect: boolean | null;
  question: {
    id: string;
    text: string;
    subject: { id: string; name: string };
    topic: { id: string; name: string } | null;
    proseText?: { title: string; author: string | null } | null;
    options: Option[];
    explanation: { text: string } | null;
  };
}

interface SubjectBreakdown {
  [subjectId: string]: { name: string; correct: number; total: number };
}

interface TopicBreakdown {
  [topicId: string]: { name: string; correct: number; total: number };
}

interface ResultDetail {
  id: string;
  score: number;
  correct: number;
  incorrect: number;
  unanswered: number;
  totalQuestions: number;
  subjectBreakdown: SubjectBreakdown;
  topicBreakdown: TopicBreakdown;
  createdAt: string;
  examSession: {
    id: string;
    mode: string;
    status: string;
    durationMinutes: number;
    /** Set for papers from the apps, which can be left and finished later. */
    usedSeconds: number | null;
    startedAt: string;
    submittedAt: string | null;
    userAnswers: QuestionAnswer[];
  };
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function scoreColor(score: number) {
  if (score >= 70) return "text-emerald-500";
  if (score >= 50) return "text-amber-500";
  return "text-red-500";
}

function verdict(score: number) {
  if (score >= 80) return "Awesome!";
  if (score >= 70) return "Great work!";
  if (score >= 50) return "Good effort — keep going.";
  return "Keep practising — you'll get there.";
}

function formatDuration(totalSeconds: number) {
  const s = Math.round(totalSeconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s % 60}s`;
  return `${s}s`;
}

// Three-quarter ring with the gap at the bottom.
const GAUGE_SIZE = 200;
const GAUGE_STROKE = 14;
const GAUGE_RADIUS = (GAUGE_SIZE - GAUGE_STROKE) / 2;
const GAUGE_ARC = 2 * Math.PI * GAUGE_RADIUS * 0.75;
const GAUGE_GAP = 2 * Math.PI * GAUGE_RADIUS - GAUGE_ARC;

function ScoreGauge({ pct }: { pct: number }) {
  const stroke = pct >= 70 ? "stroke-emerald-500" : pct >= 50 ? "stroke-amber-500" : "stroke-red-500";
  return (
    <div className="relative" style={{ width: GAUGE_SIZE, height: GAUGE_SIZE * 0.88 }} role="img" aria-label={`Score: ${pct} percent`}>
      <svg width={GAUGE_SIZE} height={GAUGE_SIZE} className="rotate-[135deg]" aria-hidden="true">
        <circle
          cx={GAUGE_SIZE / 2}
          cy={GAUGE_SIZE / 2}
          r={GAUGE_RADIUS}
          fill="none"
          strokeWidth={GAUGE_STROKE}
          strokeLinecap="round"
          strokeDasharray={`${GAUGE_ARC} ${GAUGE_GAP}`}
          className="stroke-slate-200 dark:stroke-slate-800"
        />
        <circle
          cx={GAUGE_SIZE / 2}
          cy={GAUGE_SIZE / 2}
          r={GAUGE_RADIUS}
          fill="none"
          strokeWidth={GAUGE_STROKE}
          strokeLinecap="round"
          strokeDasharray={`${(GAUGE_ARC * Math.min(Math.max(pct, 0), 100)) / 100} ${2 * Math.PI * GAUGE_RADIUS}`}
          className={stroke}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center pt-2">
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Test Score</span>
        <span className={`text-5xl font-extrabold tabular-nums ${scoreColor(pct)}`}>{pct}%</span>
      </div>
    </div>
  );
}

/** Round tick / cross / dash used in the question review. */
function StatusMark({ status, size = 28 }: { status: "correct" | "incorrect" | "none"; size?: number }) {
  const cls =
    status === "correct"
      ? "bg-emerald-500 text-white"
      : status === "incorrect"
      ? "bg-red-500 text-white"
      : "border-2 border-slate-300 dark:border-slate-600 text-slate-400";
  return (
    <span aria-hidden="true" className={`flex-shrink-0 rounded-full flex items-center justify-center ${cls}`} style={{ width: size, height: size }}>
      <svg xmlns="http://www.w3.org/2000/svg" width={size * 0.5} height={size * 0.5} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
        {status === "correct" ? <path d="M20 6 9 17l-5-5" /> : status === "incorrect" ? <path d="M18 6 6 18M6 6l12 12" /> : <path d="M6 12h12" />}
      </svg>
    </span>
  );
}

function ScoreBar({ val, color = "bg-brand-500" }: { val: number; color?: string }) {
  return (
    <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
      <div className={`h-full ${color} rounded-full transition-all`} style={{ width: `${val}%` }} />
    </div>
  );
}

// ─── Question Card ───────────────────────────────────────────────────────────

function QuestionCard({ qa, index, resultId }: { qa: QuestionAnswer; index: number; resultId: string }) {
  const [open, setOpen] = useState(false);
  const status = qa.isCorrect === true ? "correct" : qa.isCorrect === false ? "incorrect" : "none";
  const statusLabel = qa.isCorrect === true ? "Correct" : qa.isCorrect === false ? "Incorrect" : "Unanswered";
  const statusColor =
    qa.isCorrect === true
      ? "bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800"
      : qa.isCorrect === false
      ? "bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800"
      : "bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800";

  return (
    <div className={`border rounded-2xl overflow-hidden transition-all ${statusColor}`}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-start gap-4 p-5 text-left"
      >
        <StatusMark status={status} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Q{index + 1} · {qa.question.subject.name}
              {qa.question.topic ? ` · ${qa.question.topic.name}` : ""}
            </span>
            <span
              className={`ml-auto text-xs font-semibold px-2 py-0.5 rounded-full ${
                qa.isCorrect === true
                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                  : qa.isCorrect === false
                  ? "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300"
                  : "bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-400"
              }`}
            >
              {statusLabel}
            </span>
          </div>
          <p className="text-sm font-medium text-slate-800 dark:text-slate-100 line-clamp-2"><MathText text={qa.question.text} /></p>
        </div>
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`flex-shrink-0 mt-1 transition-transform text-slate-400 ${open ? "rotate-180" : ""}`}
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div className="px-5 pb-5 space-y-4 border-t border-inherit">
          {/* Full question text, with the set novel it's about */}
          {qa.question.proseText && (
            <p className="pt-4 -mb-2 text-sm text-slate-500 dark:text-slate-400">
              From <cite className="not-italic font-medium text-slate-700 dark:text-slate-200">{qa.question.proseText.title}</cite>
              {qa.question.proseText.author ? ` by ${qa.question.proseText.author}` : ""}
            </p>
          )}
          <p className="pt-4 text-slate-800 dark:text-slate-100 font-medium leading-relaxed"><MathText text={qa.question.text} /></p>

          {/* Options */}
          <div className="space-y-2">
            {qa.question.options.map((opt) => {
              const isStudentAnswer = qa.optionId === opt.id;
              const isCorrectOpt = opt.isCorrect;
              let cls = "flex items-center gap-3 p-3 rounded-xl border text-sm transition-all ";
              if (isCorrectOpt) {
                cls += "border-emerald-400 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-800 dark:text-emerald-200";
              } else if (isStudentAnswer && !isCorrectOpt) {
                cls += "border-red-400 bg-red-50 dark:bg-red-900/20 text-red-800 dark:text-red-200";
              } else {
                cls += "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400";
              }
              return (
                <div key={opt.id} className={cls}>
                  <span className="flex-shrink-0 w-5 text-center font-bold text-xs">{opt.label}</span>
                  <span className="flex-1 min-w-0"><MathText text={opt.text} /></span>
                  {isCorrectOpt && (
                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold text-xs">
                      {isStudentAnswer ? "Your answer" : "Correct answer"}
                    </span>
                  )}
                  {isStudentAnswer && !isCorrectOpt && <span className="text-red-600 dark:text-red-400 font-semibold text-xs">Your answer</span>}
                  {(isCorrectOpt || isStudentAnswer) && <StatusMark status={isCorrectOpt ? "correct" : "incorrect"} size={24} />}
                </div>
              );
            })}
          </div>

          {/* Explanation */}
          {qa.question.explanation && (
            <div className="p-4 rounded-xl bg-brand-50 dark:bg-brand-900/20 border border-brand-200 dark:border-brand-800">
              <p className="text-xs font-semibold text-brand-600 dark:text-brand-400 uppercase tracking-wider mb-2">
                💡 Explanation
              </p>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                <MathText text={qa.question.explanation.text} />
              </p>
            </div>
          )}

          <AskAi
            about={{ about: "mistake", resultId, questionId: qa.questionId }}
            title="Ask the AI"
            starters={[qa.isCorrect === false ? "Why is my answer wrong?" : "Explain the answer", "Teach me how to solve this kind"]}
          />
        </div>
      )}
    </div>
  );
}

// ─── Page ────────────────────────────────────────────────────────────────────

export default function ResultDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const searchParams = useSearchParams();
  const timedOut = searchParams.get("timeout") === "1";
  const struckOut = searchParams.get("autosubmit") === "1";

  const [result, setResult] = useState<ResultDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<"all" | "correct" | "incorrect" | "unanswered">("all");
  const router = useRouter();
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState("");
  const [streak, setStreak] = useState<number | undefined>(undefined);

  async function retryMissed() {
    setRetrying(true);
    setRetryError("");
    try {
      const data = await apiClient<{ examSession: { id: string } }>("/api/exams/retry", {
        method: "POST",
        body: JSON.stringify({ resultId: id }),
      });
      router.push(`/exam/${data.examSession.id}`);
    } catch (err) {
      setRetryError(err instanceof ApiError ? err.message : "Couldn’t start the retry. Try again.");
      setRetrying(false);
    }
  }

  useEffect(() => {
    type RawQuestion = QuestionAnswer["question"];
    type RawResult = ResultDetail & {
      subjectBreakdowns?: { subjectId: string; name: string; correct: number; total: number }[];
      topicBreakdowns?: { topicId: string; name: string; correct: number; total: number }[];
      examSession: ResultDetail["examSession"] & {
        questions?: { position: number; question: RawQuestion }[];
      };
    };

    apiClient<RawResult>(`/api/results/${id}`)
      .then((raw) => {
        // Normalise breakdown arrays → keyed-object shape the page expects
        const subjectBreakdown: SubjectBreakdown = {};
        for (const s of raw.subjectBreakdowns ?? []) {
          subjectBreakdown[s.subjectId] = { name: s.name, correct: s.correct, total: s.total };
        }
        const topicBreakdown: TopicBreakdown = {};
        for (const t of raw.topicBreakdowns ?? []) {
          topicBreakdown[t.topicId] = { name: t.name, correct: t.correct, total: t.total };
        }

        // Join question data (position-ordered) into each userAnswer
        const answerMap = new Map(
          raw.examSession.userAnswers.map((ua) => [ua.questionId, ua]),
        );
        const userAnswers: QuestionAnswer[] = (raw.examSession.questions ?? [])
          .sort((a, b) => a.position - b.position)
          .map(({ question }) => {
            const ua = answerMap.get(question.id);
            return {
              questionId: question.id,
              optionId: ua?.optionId ?? null,
              isCorrect: ua?.isCorrect ?? null,
              question,
            };
          });

        setResult({
          ...raw,
          subjectBreakdown,
          topicBreakdown,
          examSession: { ...raw.examSession, userAnswers },
        });
      })
      .catch(() => setError("Failed to load result."))
      .finally(() => setLoading(false));
  }, [id]);

  // A daily challenge's share card shows the streak.
  const isDaily = result?.examSession.mode === "DAILY";
  useEffect(() => {
    if (!isDaily) return;
    apiClient<{ streak: { current: number } }>("/api/daily")
      .then((d) => setStreak(d.streak.current))
      .catch(() => {});
  }, [isDaily]);

  if (loading) {
    return (
      <Loader className="h-screen" />
    );
  }

  if (error || !result) {
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="text-red-500">{error || "Result not found."}</div>
      </div>
    );
  }

  const subjectEntries = Object.values(result.subjectBreakdown as SubjectBreakdown);
  const allTopics = Object.values(result.topicBreakdown as TopicBreakdown);
  // Only topics under half right need work (the same line the Analytics
  // weak-topic report draws), weakest first.
  const topicEntries = allTopics
    .filter((t) => t.total > 0 && t.correct / t.total < 0.5)
    .sort((a, b) => (a.correct / a.total) - (b.correct / b.total))
    .slice(0, 5);
  // Results saved before skipped questions were counted hold answered-only
  // totals: their subject totals add up to the answered count, not the whole
  // paper. A weak topic there is still weak (skips can only lower a score),
  // but "no weak topics" can't be claimed, as skipped ones may be missing.
  const subjectTotal = subjectEntries.reduce((n, s) => n + s.total, 0);
  const skipsUncounted = result.unanswered > 0 && subjectTotal <= result.correct + result.incorrect;

  const answers = result.examSession.userAnswers;
  const filteredAnswers = answers.filter((qa) => {
    if (filter === "correct") return qa.isCorrect === true;
    if (filter === "incorrect") return qa.isCorrect === false;
    if (filter === "unanswered") return qa.isCorrect === null;
    return true;
  });

  const pct = Math.round(result.score);
  const missed = result.incorrect + result.unanswered;
  const subjectNames = subjectEntries.map((s) => s.name).slice(0, 4).join(", ");
  const dateLabel = new Date(result.createdAt).toLocaleDateString("en-NG", { day: "numeric", month: "short" });
  const answered = result.correct + result.incorrect;
  // startedAt is when the session was created, so cap at the exam length to
  // avoid counting time spent on the briefing screen as over-time.
  const { startedAt, submittedAt, durationMinutes, usedSeconds } = result.examSession;
  const secondsTaken = usedSeconds ?? (submittedAt
    ? Math.min(
        Math.max((new Date(submittedAt).getTime() - new Date(startedAt).getTime()) / 1000, 0),
        durationMinutes * 60,
      )
    : null);

  return (
    <div className="space-y-8">
      {/* Timeout banner */}
      {timedOut && (
        <div className="px-5 py-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-400 text-sm font-medium">
          ⏱️ Your exam was auto-submitted because time ran out.
        </div>
      )}
      {struckOut && (
        <div className="px-5 py-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-400 text-sm font-medium">
          Your exam was submitted automatically after 2 strikes (leaving the exam page or full screen).
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight mb-1">Exam Result</h1>
          <p className="text-slate-500 dark:text-slate-400">
            {modeLabel(result.examSession.mode)} ·{" "}
            {new Date(result.createdAt).toLocaleDateString("en-NG", {
              day: "numeric",
              month: "short",
              year: "numeric",
            })}
          </p>
        </div>
        <Link href="/results" className="btn-secondary text-sm px-5 py-2">← Back to My Exams</Link>
      </div>

      {/* Score hero */}
      <div className="glass-panel p-6 sm:p-8 rounded-3xl flex flex-col items-center gap-6">
        <ScoreGauge pct={pct} />
        <div className="text-center -mt-2">
          <p className="text-xl font-bold">{verdict(pct)}</p>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            You got {result.correct} of {result.totalQuestions} questions right.
          </p>
        </div>
        <div className="w-full grid grid-cols-3 gap-3">
          {[
            { label: "Answered", value: `${answered}/${result.totalQuestions}` },
            { label: "Avg. per question", value: answered > 0 && secondsTaken !== null ? formatDuration(secondsTaken / answered) : "—" },
            { label: "Time taken", value: secondsTaken !== null ? formatDuration(secondsTaken) : "—" },
          ].map(({ label, value }) => (
            <div key={label} className="rounded-2xl bg-slate-100/80 dark:bg-slate-800/60 px-2 py-3 text-center">
              <div className="text-lg sm:text-xl font-bold tabular-nums">{value}</div>
              <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">{label}</div>
            </div>
          ))}
        </div>
        <div className="w-full grid grid-cols-3 gap-4">
          {[
            { label: "Correct", value: result.correct, color: "text-emerald-600 dark:text-emerald-400", bg: "bg-emerald-500" },
            { label: "Incorrect", value: result.incorrect, color: "text-red-600 dark:text-red-400", bg: "bg-red-500" },
            { label: "Unanswered", value: result.unanswered, color: "text-slate-500 dark:text-slate-400", bg: "bg-slate-400" },
          ].map(({ label, value, color, bg }) => (
            <div key={label} className="text-center">
              <div className={`text-3xl font-bold ${color}`}>{value}</div>
              <div className="text-xs text-slate-500 font-medium mt-1">{label}</div>
              <div className="mt-2 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full ${bg} rounded-full`}
                  style={{ width: `${(value / result.totalQuestions) * 100}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Next steps: retry what was missed, share the score */}
      <div className="grid gap-3 sm:grid-cols-2">
        {missed > 0 ? (
          <div>
            <button
              type="button"
              onClick={retryMissed}
              disabled={retrying}
              className="btn-primary w-full flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>
              {retrying ? "Starting…" : `Retry the ${missed} you missed`}
            </button>
            {retryError && <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">{retryError}</p>}
          </div>
        ) : (
          <p className="rounded-xl bg-mint-500/10 border border-mint-500/30 px-4 py-2.5 text-center text-sm font-semibold text-mint-700 dark:text-mint-300">
            Every question right. Nothing to retry.
          </p>
        )}
        <ShareScoreButton
          kind={isDaily ? "daily" : "result"}
          card={{
            headline: isDaily ? `${result.correct}/${result.totalQuestions}` : `${pct}%`,
            label: isDaily ? "Daily challenge" : modeLabel(result.examSession.mode),
            detail: [subjectNames, dateLabel].filter(Boolean).join(" · "),
            streak,
            text: (url) =>
              isDaily
                ? `I got ${result.correct}/${result.totalQuestions} on the Acadmate daily challenge${streak && streak >= 2 ? `, ${streak} days in a row 🔥` : ""}. Can you beat it? ${url}`
                : `I scored ${pct}% (${result.correct}/${result.totalQuestions}) in a ${modeLabel(result.examSession.mode).toLowerCase()}${subjectNames ? ` on ${subjectNames}` : ""} on Acadmate. Can you beat it? ${url}`,
          }}
        />
      </div>

      {/* Breakdowns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Subject breakdown */}
        <div className="glass-panel p-6 rounded-2xl space-y-5">
          <h2 className="text-xl font-bold">Subject Breakdown</h2>
          {subjectEntries.length === 0 ? (
            <p className="text-slate-500 text-sm">No subject data available.</p>
          ) : (
            subjectEntries.map((s) => {
              const pct = s.total > 0 ? Math.round((s.correct / s.total) * 100) : 0;
              return (
                <div key={s.name}>
                  <div className="flex justify-between mb-1.5">
                    <span className="text-sm font-medium">{s.name}</span>
                    <span className={`text-sm font-bold ${pct >= 70 ? "text-emerald-500" : pct >= 50 ? "text-amber-500" : "text-red-500"}`}>
                      {pct}%
                    </span>
                  </div>
                  <ScoreBar
                    val={pct}
                    color={pct >= 70 ? "bg-emerald-500" : pct >= 50 ? "bg-amber-500" : "bg-red-500"}
                  />
                  <p className="text-xs text-slate-500 mt-1">{s.correct}/{s.total} correct</p>
                </div>
              );
            })
          )}
        </div>

        {/* Weak topics */}
        <div className="glass-panel p-6 rounded-2xl space-y-5">
          <h2 className="text-xl font-bold">Topics to Improve</h2>
          {topicEntries.length === 0 ? (
            <p className="text-slate-500 text-sm">
              {allTopics.length === 0
                ? "No topic data available."
                : skipsUncounted
                ? "No weak topics among the questions you answered. Skipped questions aren't counted by topic for this older result."
                : "No weak topics this time: you got at least half right in every topic."}
            </p>
          ) : (
            topicEntries.map((t) => {
              const pct = t.total > 0 ? Math.round((t.correct / t.total) * 100) : 0;
              return (
                <div key={t.name}>
                  <div className="flex justify-between mb-1.5">
                    <span className="text-sm font-medium">{t.name}</span>
                    <span className="text-sm font-bold text-red-500">{pct}%</span>
                  </div>
                  <ScoreBar val={pct} color="bg-red-400" />
                  <p className="text-xs text-slate-500 mt-1">{t.correct}/{t.total} correct</p>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Per-question review */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <h2 className="text-xl font-bold">Question Review</h2>
          <div className="flex gap-2 flex-wrap">
            {(["all", "correct", "incorrect", "unanswered"] as const).map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                aria-pressed={filter === f}
                className={`min-h-10 px-4 py-2 rounded-full text-sm font-semibold transition-all ${
                  filter === f
                    ? "bg-brand-600 text-white"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700"
                }`}
              >
                {f === "all" ? `All (${answers.length})` : f === "correct" ? `Correct (${result.correct})` : f === "incorrect" ? `Incorrect (${result.incorrect})` : `Skipped (${result.unanswered})`}
              </button>
            ))}
          </div>
        </div>

        {filteredAnswers.length === 0 ? (
          <p className="text-slate-500 text-sm text-center py-8">No questions match this filter.</p>
        ) : (
          <div className="space-y-3">
            {filteredAnswers.map((qa) => (
              <QuestionCard key={qa.questionId} qa={qa} index={answers.indexOf(qa)} resultId={result.id} />
            ))}
          </div>
        )}
      </div>

      {/* Start new exam CTA */}
      <div className="glass-panel p-6 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-4">
        <div>
          <h3 className="font-bold text-lg">Ready for another round?</h3>
          <p className="text-slate-500 dark:text-slate-400 text-sm mt-1">Keep practising to improve your score.</p>
        </div>
        <Link href="/exam/new" className="btn-primary flex items-center gap-2 whitespace-nowrap">
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="5 3 19 12 5 21 5 3"/></svg>
          Start New Exam
        </Link>
      </div>
    </div>
  );
}
