"use client";

import { useState, useEffect, useCallback, useRef, use } from "react";
import { useRouter } from "next/navigation";
import { BrandMark } from "@/app/components/BrandMark";
import Timer from "../components/Timer";
import QuestionGrid from "../components/QuestionGrid";
import Calculator from "../components/Calculator";
import MathText from "@/app/components/MathText";
import PassageReader from "../components/PassageReader";
import { splitPassage, previousWithPassage } from "@/lib/passage";
import Loader from "@/app/components/Loader";
import { apiClient } from "@/lib/api/client";
import { useExamGuard, AWAY_GRACE_SECONDS } from "../hooks/useExamGuard";
import type { StrikeWarning } from "../hooks/useExamGuard";
import { useCoarsePointer } from "../hooks/useCoarsePointer";
import ExamBriefing from "../components/ExamBriefing";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Option {
  id: string;
  label: string;
  text: string;
  sortOrder: number;
}

interface Question {
  id: string;
  text: string;
  imageUrl: string | null;
  subject: { id: string; name: string; code: string };
  topic: { id: string; name: string } | null;
  /** The set novel a question is about (there is no passage to show). */
  proseText?: { title: string; author: string | null } | null;
  options: Option[];
}

interface SessionQuestion {
  position: number;
  markedReview: boolean;
  question: Question;
}

interface ExamSession {
  id: string;
  mode: string;
  status: string;
  totalQuestions: number;
  durationMinutes: number;
  expiresAt: string | null;
  startedAt: string;
  questions: SessionQuestion[];
  userAnswers: { questionId: string; optionId: string | null }[];
  result?: { id: string } | null;
}

// ─── Page ────────────────────────────────────────────────────────────────────

export default function ExamPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();

  const [session, setSession] = useState<ExamSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string | null>>({});
  const [markedReview, setMarkedReview] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);
  const [showCalculator, setShowCalculator] = useState(false);
  const [showMobileNav, setShowMobileNav] = useState(false);
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [reportedQuestions, setReportedQuestions] = useState<Set<string>>(new Set());
  const [examStarted, setExamStarted] = useState(false);
  // Submit dialog focus: "Keep working" gets focus on open, and focus goes back
  // to whatever opened it on close (often an answer option).
  const keepWorkingRef = useRef<HTMLButtonElement>(null);
  const submitOpenerRef = useRef<HTMLElement | null>(null);

  // Fetch exam session
  useEffect(() => {
    apiClient<{ examSession: ExamSession }>(`/api/exams/${id}`)
      .then(({ examSession: s }) => {
        // Already finished — send to results page instead of showing exam UI
        if (s.status === "SUBMITTED" || s.status === "TIMED_OUT") {
          router.replace(s.result?.id ? `/results/${s.result.id}` : "/results");
          return;
        }
        if (s.status === "ABANDONED") {
          router.replace("/results");
          return;
        }
        setSession(s);
        const saved: Record<string, string | null> = {};
        for (const a of s.userAnswers) saved[a.questionId] = a.optionId;
        setAnswers(saved);
        const marked: Record<string, boolean> = {};
        for (const sq of s.questions) {
          if (sq.markedReview) marked[sq.question.id] = true;
        }
        setMarkedReview(marked);
      })
      .catch(() => setError("Failed to load exam. Please refresh."))
      .finally(() => setLoading(false));
  }, [id, router]);

  // Disable copy, cut, and right-click for the lifetime of the exam page
  useEffect(() => {
    if (!session) return;
    const block = (e: Event) => e.preventDefault();
    document.addEventListener("copy", block);
    document.addEventListener("cut", block);
    document.addEventListener("contextmenu", block);
    return () => {
      document.removeEventListener("copy", block);
      document.removeEventListener("cut", block);
      document.removeEventListener("contextmenu", block);
    };
  }, [session]);

  const questions = session?.questions ?? [];
  const currentSQ = questions[currentIndex];
  const currentQ = currentSQ?.question;
  // A comprehension question's passage goes in its own reader (see lib/passage).
  const passage = currentQ ? splitPassage(currentQ.text) : null;
  const passageSameAs = passage ? previousWithPassage(questions.map((sq) => sq.question.text), currentIndex, passage.passage) : null;

  // Auto-save answer to backend
  const saveAnswer = useCallback(
    async (questionId: string, optionId: string | null) => {
      await apiClient(`/api/exams/${id}/answers`, {
        method: "POST",
        body: JSON.stringify({ answers: [{ questionId, optionId }] }),
      }).catch(() => {});
    },
    [id]
  );

  // Toggle mark for review
  const toggleMarkReview = useCallback(
    async (questionId: string) => {
      const next = !markedReview[questionId];
      setMarkedReview((prev) => ({ ...prev, [questionId]: next }));
      await apiClient(`/api/exams/${id}/review`, {
        method: "PATCH",
        body: JSON.stringify({ questionId, markedReview: next }),
      }).catch(() => {});
    },
    [id, markedReview]
  );

  const handleOptionSelect = (optionId: string) => {
    const qid = currentQ.id;
    setAnswers((prev) => ({ ...prev, [qid]: optionId }));
    saveAnswer(qid, optionId);
  };

  const handleSubmit = () => {
    if (submitting) return;
    setSubmitError("");
    submitOpenerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setShowSubmitConfirm(true);
  };

  const confirmSubmit = async () => {
    if (submitting) return;
    setSubmitting(true);
    setSubmitError("");
    try {
      const data = await apiClient<{ result: { id: string } }>(`/api/exams/${id}/submit`, { method: "POST" });
      exitFullscreen();
      router.push(`/results/${data.result.id}`);
    } catch {
      setSubmitError("Failed to submit exam. Please try again.");
      setSubmitting(false);
    }
  };

  const handleReportQuestion = useCallback(
    async (questionId: string) => {
      if (reportedQuestions.has(questionId)) return;
      setReportedQuestions((prev) => new Set(prev).add(questionId));
      await apiClient(`/api/questions/${questionId}/flag`, { method: "POST" }).catch(() => {});
    },
    [reportedQuestions]
  );

  const handleExpire = async () => {
    try {
      const data = await apiClient<{ result: { id: string } }>(`/api/exams/${id}/submit`, { method: "POST" });
      exitFullscreen();
      router.push(`/results/${data.result.id}?timeout=1`);
    } catch { /* session already expired */ }
  };

  // Auto-submit used by the exam guard on strike exhaustion
  const handleAutoSubmit = useCallback(async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const data = await apiClient<{ result: { id: string } }>(`/api/exams/${id}/submit`, { method: "POST" });
      exitFullscreen();
      router.push(`/results/${data.result.id}?autosubmit=1`);
    } catch {
      setSubmitting(false);
    }
    // exitFullscreen is a stable useCallback; the hook is declared after this
    // memo so it can't be listed in deps without a TDZ error.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, router, submitting]);

  // Phones skip fullscreen: it drops on scroll or when the keyboard opens and can
  // force rotation, which gave false strikes. Tab and app switching still counts.
  const touch = useCoarsePointer();
  const { strikes, warning, isFullscreen, dismissWarning, requestFullscreen, exitFullscreen } =
    useExamGuard(session !== null && examStarted, handleAutoSubmit, {
      requireFullscreen: !touch,
      storageKey: `acadmate:strikes:exam:${id}`,
    });

  // Keyboard shortcuts, as in the JAMB CBT: A–E answer, N next, P previous.
  // Plus M to mark for review and S to open the submit dialog. Arrow keys are
  // left alone on purpose: on a focused option they already move between the
  // radio buttons, so they would change the answer by accident.
  useEffect(() => {
    if (!session || !examStarted) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const target = e.target as HTMLElement | null;
      const typing =
        target?.isContentEditable ||
        target?.tagName === "TEXTAREA" ||
        (target?.tagName === "INPUT" && (target as HTMLInputElement).type !== "radio");
      if (typing) return;
      if (e.key === "Escape") {
        if (showSubmitConfirm && !submitting) setShowSubmitConfirm(false);
        if (showMobileNav) setShowMobileNav(false);
        return;
      }
      // Dialogs and the calculator own the keyboard while open.
      if (showSubmitConfirm || showMobileNav || showCalculator || warning || submitting) return;

      const q = session.questions[currentIndex]?.question;
      if (!q) return;
      const key = e.key.toUpperCase();
      const option = q.options.find((o) => o.label.toUpperCase() === key);
      if (option) {
        e.preventDefault();
        handleOptionSelect(option.id);
      } else if (key === "N") {
        e.preventDefault();
        setCurrentIndex((i) => Math.min(session.questions.length - 1, i + 1));
      } else if (key === "P") {
        e.preventDefault();
        setCurrentIndex((i) => Math.max(0, i - 1));
      } else if (key === "M") {
        e.preventDefault();
        toggleMarkReview(q.id);
      } else if (key === "S") {
        e.preventDefault();
        handleSubmit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Move focus into the submit dialog when it opens, and back when it closes.
  // Without this, pressing S while an answer option has focus left focus on that
  // radio behind the dialog, where an arrow key would silently change the answer.
  // The rest of the page is also made inert while the dialog is open (see <main>).
  // A strike warning can appear on top of the open dialog (the student left the
  // tab). The warning takes focus while it shows, and the dialog is inert under
  // it; when the warning closes, focus comes back to the dialog, not to <body>.
  useEffect(() => {
    if (showSubmitConfirm) {
      if (!warning) keepWorkingRef.current?.focus();
    } else if (submitOpenerRef.current) {
      const opener = submitOpenerRef.current;
      submitOpenerRef.current = null;
      if (opener.isConnected) opener.focus();
    }
  }, [showSubmitConfirm, warning]);

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Loader className="py-8" />
      </div>
    );
  }

  if (error || !session || !currentQ) {
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="text-red-500">{error || "Exam not found."}</div>
      </div>
    );
  }

  // Briefing gate — shown before the exam starts
  if (!examStarted) {
    return (
      <ExamBriefing
        mode={session.mode}
        totalQuestions={session.totalQuestions}
        durationMinutes={session.durationMinutes}
        onStart={async () => {
          const { expiresAt } = await apiClient<{ expiresAt: string }>(
            `/api/exams/${id}/start`,
            { method: "POST" },
          );
          setSession((prev) => prev ? { ...prev, expiresAt } : prev);
          setExamStarted(true);
        }}
      />
    );
  }

  const answeredQuestionIds = new Set(
    Object.entries(answers)
      .filter(([, v]) => v !== null)
      .map(([k]) => k)
  );
  const answeredIndexes = questions
    .map((sq, i) => (answeredQuestionIds.has(sq.question.id) ? i : -1))
    .filter((i) => i >= 0);

  const markedIndexes = questions
    .map((sq, i) => (markedReview[sq.question.id] ? i : -1))
    .filter((i) => i >= 0);

  const minutesRemaining = session.expiresAt
    ? Math.max(0, Math.floor((new Date(session.expiresAt).getTime() - Date.now()) / 60000))
    : session.durationMinutes;

  const isCurrentMarked = !!markedReview[currentQ.id];
  const hasMath = questions.some((sq) => sq.question.subject.code === "MTH");

  return (
    <div className="flex h-full w-full">
      {/* Mobile Question Navigator Sheet */}
      {showMobileNav && (
        <div className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end">
          <div className="absolute inset-0 bg-black/50" onClick={() => setShowMobileNav(false)} />
          <div className="relative bg-white dark:bg-slate-950 rounded-t-2xl p-5 shadow-2xl max-h-[70vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-bold text-base">Question Navigator</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {answeredIndexes.length} of {questions.length} answered
                  {markedIndexes.length > 0 && `, ${markedIndexes.length} marked for review`}
                </p>
              </div>
              <button onClick={() => setShowMobileNav(false)} className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800">
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
              </button>
            </div>
            <QuestionGrid
              totalQuestions={questions.length}
              currentQuestion={currentIndex}
              answeredQuestions={answeredIndexes}
              markedQuestions={markedIndexes}
              onSelect={(idx) => { setCurrentIndex(idx); setShowMobileNav(false); }}
            />
            <div className="flex items-center gap-4 mt-4 text-xs text-slate-500 flex-wrap">
              <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-brand-600 inline-block" />Current</span>
              <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-emerald-400 inline-block" />Answered</span>
              <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-amber-400 inline-block" />Marked for review</span>
              <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-slate-200 dark:bg-slate-700 border border-slate-300 inline-block" />Unanswered</span>
            </div>
          </div>
        </div>
      )}

      {/* Main Exam Area */}
      {/* inert while a dialog is open: nothing behind it can be focused, clicked
          or changed with the keyboard (the dialogs render outside <main>). */}
      <main className="flex-1 flex flex-col items-center min-w-0" inert={showSubmitConfirm || showMobileNav}>
        {/* Top Bar */}
        <header className="w-full flex items-center justify-between px-3 sm:px-8 py-2 sm:py-4 bg-white/80 dark:bg-navy-950/80 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex-shrink-0 gap-2">
          <div className="flex items-center gap-2 sm:gap-4 min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-shrink-0">
              <BrandMark size={28} />
              <span className="font-bold tracking-tight hidden sm:block">Acadmate</span>
            </div>
            <div className="h-5 w-px bg-slate-200 dark:bg-slate-800 hidden sm:block flex-shrink-0" />
            {/* Tappable counter — opens mobile navigator */}
            <button
              onClick={() => setShowMobileNav(true)}
              aria-label={`Question ${currentIndex + 1} of ${questions.length}. Open question navigator`}
              className="flex-shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs sm:text-sm font-bold tabular-nums lg:cursor-default lg:pointer-events-none"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="lg:hidden"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>
              {String(currentIndex + 1).padStart(2, "0")} of {questions.length}
            </button>
            {/* How much of the paper has been answered */}
            <div
              role="progressbar"
              aria-label="Questions answered"
              aria-valuenow={answeredIndexes.length}
              aria-valuemin={0}
              aria-valuemax={questions.length}
              className="flex-1 min-w-6 h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
            >
              <div
                className="h-full rounded-full bg-brand-600 dark:bg-brand-400 transition-[width] duration-300"
                style={{ width: `${(answeredIndexes.length / questions.length) * 100}%` }}
              />
            </div>
          </div>

          <Timer initialMinutes={minutesRemaining} totalMinutes={session.durationMinutes} onExpire={handleExpire} />

          {/* Fullscreen nudge + strike counter */}
          <div className="flex items-center gap-2 flex-shrink-0">
            {!touch && !isFullscreen && (
              <button
                onClick={requestFullscreen}
                title="Enter fullscreen"
                className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-900/40 transition-colors"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/></svg>
                Fullscreen
              </button>
            )}
            {strikes > 0 && (
              <span className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-red-100 dark:bg-red-950/40 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800">
                ⚠ {strikes}/{2}
              </span>
            )}
          </div>

          <button
            onClick={handleSubmit}
            disabled={submitting}
            className="btn-secondary text-xs sm:text-sm px-3 sm:px-4 py-1.5 sm:py-2 border-red-200 text-red-600 hover:bg-red-50 hover:border-red-300 dark:border-red-900/50 dark:text-red-400 dark:hover:bg-red-950/30 disabled:opacity-50 disabled:cursor-not-allowed flex-shrink-0"
          >
            {submitting ? "Submitting…" : "Submit"}
          </button>
        </header>

        {/* Question View */}
        <div className="w-full max-w-3xl px-4 sm:px-6 flex flex-col flex-1 overflow-hidden min-h-0">
          {/* Scrollable question + options area */}
          <div className="flex-1 overflow-y-auto py-6 sm:py-10 min-h-0">
            <div className="mb-5 sm:mb-6 rounded-3xl bg-brand-600 dark:bg-brand-950/70 dark:border dark:border-brand-500/30 text-white p-5 sm:p-8 shadow-lg shadow-brand-600/15">
              <div className="flex items-center gap-2 mb-4 flex-wrap">
                <div className="ml-auto flex items-center gap-2">
                  {/* Mark for review (M) */}
                  <button
                    onClick={() => toggleMarkReview(currentQ.id)}
                    title={isCurrentMarked ? "Unmark (M)" : "Mark for review (M)"}
                    aria-pressed={isCurrentMarked}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition-all border ${
                      isCurrentMarked
                        ? "bg-amber-400 border-amber-400 text-amber-950"
                        : "bg-white/10 border-white/25 text-white hover:bg-white/20"
                    }`}
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill={isCurrentMarked ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>
                    </svg>
                    {isCurrentMarked ? "Marked" : "Mark for review"}
                  </button>
                  {/* Flag — report bad question */}
                  <button
                    onClick={() => handleReportQuestion(currentQ.id)}
                    disabled={reportedQuestions.has(currentQ.id)}
                    title="Report an issue with this question"
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition-all border ${
                      reportedQuestions.has(currentQ.id)
                        ? "bg-white/10 border-white/25 text-white opacity-60 cursor-not-allowed"
                        : "bg-white/10 border-white/25 text-white hover:bg-white/20"
                    }`}
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill={reportedQuestions.has(currentQ.id) ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/>
                      <line x1="4" x2="4" y1="22" y2="15"/>
                    </svg>
                    {reportedQuestions.has(currentQ.id) ? "Reported" : "Report"}
                  </button>
                </div>
              </div>
              <div className="text-center">
                <p className="text-2xl sm:text-3xl font-bold tracking-tight">
                  Question <span className="text-amber-300 tabular-nums">{String(currentIndex + 1).padStart(2, "0")}</span>
                </p>
                <p className="mt-1 text-sm text-brand-100/80">
                  {currentQ.subject.name}
                  {currentQ.topic ? ` · ${currentQ.topic.name}` : ""}
                </p>
              </div>
              <div className="my-4 sm:my-5 border-t border-dashed border-white/25" />
              {currentQ.proseText && (
                <p className="mb-2 text-sm text-brand-100/90">
                  From <cite className="not-italic font-semibold text-white">{currentQ.proseText.title}</cite>
                  {currentQ.proseText.author ? ` by ${currentQ.proseText.author}` : ""}
                </p>
              )}
              {passage && <PassageReader key={currentQ.id} split={passage} sameAs={passageSameAs} />}
              <h2 className="text-lg sm:text-xl font-medium leading-relaxed">
                <MathText text={passage ? passage.stem : currentQ.text} />
              </h2>
              {currentQ.imageUrl && (
                <img
                  src={currentQ.imageUrl}
                  alt="Question diagram"
                  className="mt-4 max-h-64 rounded-xl bg-white object-contain"
                />
              )}
            </div>

            <div className="space-y-3 sm:space-y-4">
              {currentQ.options.map((option) => {
                const isSelected = answers[currentQ.id] === option.id;
                return (
                  <label
                    key={option.id}
                    className={`flex items-center gap-3 p-3.5 sm:p-4 rounded-2xl border-2 cursor-pointer transition-all focus-within:ring-2 focus-within:ring-brand-500/50 ${
                      isSelected
                        ? "border-brand-600 dark:border-brand-400 bg-brand-50 dark:bg-brand-900/25"
                        : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white/70 dark:bg-slate-900/50"
                    }`}
                  >
                    <input
                      type="radio"
                      name={`question-${currentQ.id}`}
                      className="sr-only"
                      checked={isSelected}
                      onChange={() => handleOptionSelect(option.id)}
                    />
                    <span className={`flex-shrink-0 w-6 text-center font-bold text-sm ${isSelected ? "text-brand-600 dark:text-brand-300" : "text-slate-400"}`}>
                      {option.label}
                    </span>
                    <span
                      className={`flex-1 min-w-0 text-base sm:text-lg ${
                        isSelected
                          ? "font-medium text-brand-900 dark:text-brand-100"
                          : "text-slate-700 dark:text-slate-300"
                      }`}
                    >
                      <MathText text={option.text} />
                    </span>
                    <span
                      aria-hidden="true"
                      className={`flex-shrink-0 w-7 h-7 rounded-full border-2 flex items-center justify-center transition-colors ${
                        isSelected
                          ? "border-brand-600 bg-brand-600 dark:border-brand-400 dark:bg-brand-400 text-white dark:text-slate-950"
                          : "border-slate-300 dark:border-slate-700"
                      }`}
                    >
                      {isSelected && (
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Navigation — always pinned at the bottom */}
          <div className="flex-shrink-0 flex items-center justify-between py-3 sm:py-5 border-t border-slate-200 dark:border-slate-800">
            <button
              onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
              disabled={currentIndex === 0}
              className={`px-5 py-2.5 sm:px-6 sm:py-3 rounded-full font-semibold flex items-center gap-2 transition-all text-sm sm:text-base ${
                currentIndex === 0
                  ? "opacity-50 cursor-not-allowed bg-slate-100 dark:bg-slate-900 text-slate-400"
                  : "btn-secondary"
              }`}
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m15 18-6-6 6-6" />
              </svg>
              Previous
            </button>

            {/* Calculator trigger — only shown when Mathematics is in the session */}
            {hasMath && (
              <button
                onClick={() => setShowCalculator(true)}
                title="Open calculator"
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all text-xs font-semibold"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect width="16" height="20" x="4" y="2" rx="2" />
                  <line x1="8" x2="16" y1="6" y2="6" />
                  <line x1="8" x2="8" y1="12" y2="12" />
                  <line x1="12" x2="12" y1="12" y2="12" />
                  <line x1="16" x2="16" y1="12" y2="12" />
                  <line x1="8" x2="8" y1="16" y2="16" />
                  <line x1="12" x2="12" y1="16" y2="16" />
                  <line x1="16" x2="16" y1="16" y2="16" />
                  <line x1="8" x2="8" y1="20" y2="20" />
                  <line x1="12" x2="16" y1="20" y2="20" />
                </svg>
                <span className="hidden sm:inline">Calculator</span>
              </button>
            )}

            <button
              onClick={() => setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))}
              disabled={currentIndex === questions.length - 1}
              className={`px-5 py-2.5 sm:px-8 sm:py-3 rounded-full font-semibold flex items-center gap-2 transition-all text-sm sm:text-base ${
                currentIndex === questions.length - 1
                  ? "opacity-50 cursor-not-allowed bg-slate-100 dark:bg-slate-900 text-slate-400"
                  : "btn-primary"
              }`}
            >
              Next
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m9 18 6-6-6-6" />
              </svg>
            </button>
          </div>
        </div>
      </main>

      {/* Strike warning modal */}
      {warning && <StrikeWarningModal warning={warning} onDismiss={dismissWarning} />}

      {/* Calculator modal */}
      {showCalculator && <Calculator onClose={() => setShowCalculator(false)} />}

      {/* Submit confirmation modal */}
      {showSubmitConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="submit-confirm-title"
          onKeyDown={trapTabInDialog}
          inert={!!warning}
        >
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => !submitting && setShowSubmitConfirm(false)}
          />
          <div className="relative w-full max-w-md bg-white dark:bg-slate-950 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-7">
            <div className="flex items-start gap-4">
              <div className="flex-shrink-0 w-11 h-11 rounded-full bg-red-100 dark:bg-red-900/30 flex items-center justify-center">
                <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-red-600 dark:text-red-400">
                  <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/>
                  <path d="M12 9v4"/>
                  <path d="M12 17h.01"/>
                </svg>
              </div>
              <div className="min-w-0 flex-1">
                <h3 id="submit-confirm-title" className="font-bold text-lg text-slate-900 dark:text-slate-100">
                  Submit exam?
                </h3>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  Once submitted, you can&apos;t change your answers.
                </p>
              </div>
            </div>

            <div className="mt-5 rounded-xl bg-slate-50 dark:bg-slate-900/60 p-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Answered</span>
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  {answeredIndexes.length} / {questions.length}
                </span>
              </div>
              {questions.length - answeredIndexes.length > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Unanswered</span>
                  <span className="font-semibold text-red-600 dark:text-red-400">
                    {questions.length - answeredIndexes.length}
                  </span>
                </div>
              )}
              {markedIndexes.length > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Marked for review</span>
                  <span className="font-semibold text-amber-600 dark:text-amber-400">
                    {markedIndexes.length}
                  </span>
                </div>
              )}
            </div>

            {submitError && (
              <p className="mt-4 text-sm text-red-600 dark:text-red-400">{submitError}</p>
            )}

            <div className="mt-6 flex gap-3 justify-end">
              <button
                ref={keepWorkingRef}
                onClick={() => setShowSubmitConfirm(false)}
                disabled={submitting}
                className="btn-secondary px-4 py-2 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Keep working
              </button>
              <button
                onClick={confirmSubmit}
                disabled={submitting}
                className="px-4 py-2 rounded-xl font-semibold text-sm bg-red-600 hover:bg-red-700 text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {submitting ? "Submitting…" : "Submit exam"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Right Sidebar — question navigator */}
      <aside className="w-80 bg-white/90 dark:bg-navy-950/90 backdrop-blur-md border-l border-slate-200 dark:border-slate-800 flex-col hidden lg:flex" inert={showSubmitConfirm || showMobileNav}>
        <div className="p-6 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-bold text-lg">Question Navigator</h3>
          <p className="text-sm text-slate-500 mt-1">
            {answeredIndexes.length} of {questions.length} answered
            {markedIndexes.length > 0 && `, ${markedIndexes.length} marked for review`}
          </p>
        </div>

        <div className="flex-1 p-6 flex flex-col">
          <QuestionGrid
            totalQuestions={questions.length}
            currentQuestion={currentIndex}
            answeredQuestions={answeredIndexes}
            markedQuestions={markedIndexes}
            onSelect={(idx) => setCurrentIndex(idx)}
          />

          <div className="mt-8 space-y-3 p-4 bg-slate-50 dark:bg-slate-900/50 rounded-xl">
            <div className="flex items-center gap-3">
              <div className="w-3 h-3 rounded-full bg-brand-600"></div>
              <span className="text-sm font-medium">Current</span>
            </div>
            <div className="flex items-center gap-3">
              <div className="w-3 h-3 rounded-full bg-emerald-400"></div>
              <span className="text-sm font-medium text-slate-600 dark:text-slate-400">Answered</span>
            </div>
            <div className="flex items-center gap-3">
              <div className="w-3 h-3 rounded-full bg-amber-400"></div>
              <span className="text-sm font-medium text-slate-600 dark:text-slate-400">Marked for review</span>
            </div>
            <div className="flex items-center gap-3">
              <div className="w-3 h-3 rounded-full bg-slate-200 dark:bg-slate-700 border border-slate-300 dark:border-slate-600"></div>
              <span className="text-sm font-medium text-slate-600 dark:text-slate-400">Unanswered</span>
            </div>
          </div>

          <div className="mt-4 p-4 rounded-xl border border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
            <p className="font-semibold text-slate-700 dark:text-slate-300 mb-2">Keyboard</p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
              {SHORTCUTS.map(([keys, action]) => (
                <div key={keys} className="contents">
                  <dt><kbd className="font-sans font-semibold px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700">{keys}</kbd></dt>
                  <dd>{action}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </aside>
    </div>
  );
}

/**
 * Keeps Tab and Shift+Tab inside a modal: from the last control Tab wraps to
 * the first, and from the first Shift+Tab wraps to the last. With the page
 * behind made inert, focus would otherwise leave for the browser's own controls.
 */
function trapTabInDialog(e: React.KeyboardEvent<HTMLElement>) {
  if (e.key !== "Tab") return;
  const focusable = [
    ...e.currentTarget.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ];
  if (focusable.length === 0) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const current = document.activeElement;
  if (e.shiftKey && (current === first || !e.currentTarget.contains(current))) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && (current === last || !e.currentTarget.contains(current))) {
    e.preventDefault();
    first.focus();
  }
}

const SHORTCUTS: [string, string][] = [
  ["A–D", "Choose an answer"],
  ["N", "Next question"],
  ["P", "Previous question"],
  ["M", "Mark for review"],
  ["S", "Submit"],
];

// ─── Strike Warning Modal ─────────────────────────────────────────────────────

function StrikeWarningModal({
  warning,
  onDismiss,
}: {
  warning: StrikeWarning;
  onDismiss: () => void;
}) {
  const { type, strike, isFinal } = warning;

  const reason =
    type === "tab"
      ? `You left the exam page for ${AWAY_GRACE_SECONDS} seconds or more`
      : "You exited fullscreen mode";


  return (
    <div
      className="fixed inset-0 z-[999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="strike-warning-title"
      onKeyDown={trapTabInDialog}
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-950 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        {/* Coloured top bar */}
        <div className={`h-1.5 w-full ${isFinal ? "bg-red-600" : "bg-amber-500"}`} />

        <div className="p-6 sm:p-8 space-y-5">
          {/* Icon + heading */}
          <div className="flex items-start gap-4">
            <div className={`flex-shrink-0 w-12 h-12 rounded-full flex items-center justify-center ${
              isFinal ? "bg-red-100 dark:bg-red-900/30" : "bg-amber-100 dark:bg-amber-900/30"
            }`}>
              {isFinal ? (
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-red-600 dark:text-red-400">
                  <circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>
                </svg>
              ) : (
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-amber-600 dark:text-amber-400">
                  <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>
                </svg>
              )}
            </div>
            <div>
              <h2 id="strike-warning-title" className="font-bold text-lg text-slate-900 dark:text-slate-100">
                {isFinal ? "Exam Auto-Submitted" : `Strike ${strike} of ${2}`}
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">{reason}</p>
            </div>
          </div>

          {/* Body */}
          <div className={`rounded-xl p-4 text-sm ${
            isFinal
              ? "bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300"
              : "bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300"
          }`}>
            {isFinal
              ? "You have used both strikes. Your exam is being submitted now. You will be redirected to your results shortly."
              : `This is a monitored exam. One more violation will automatically submit your exam.`}
          </div>

          {/* Action */}
          {!isFinal && (
            <button
              onClick={onDismiss}
              autoFocus
              className="w-full py-3 rounded-xl font-bold text-sm bg-brand-600 hover:bg-brand-700 text-white transition-colors"
            >
              I understand — return to exam
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
