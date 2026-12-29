"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { apiClient } from "@/lib/api/client";
import { AUTH_LINK, AuthCard, AuthHeading } from "@/app/components/AuthCard";
import { ExamScreen } from "@/app/components/ExamScreen";
import Loader from "@/app/components/Loader";

interface ExamInfo {
  id: string;
  title: string;
  description: string | null;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  questionCount: number;
}

function useCountdown(target: string | null) {
  const [remaining, setRemaining] = useState<number | null>(null);
  useEffect(() => {
    if (!target) return;
    const tick = () => {
      const diff = Math.floor((new Date(target).getTime() - Date.now()) / 1000);
      setRemaining(Math.max(0, diff));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [target]);
  return remaining;
}

function fmtCountdown(sec: number) {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  return `${m}m ${s}s`;
}

function fmt(iso: string) {
  return new Date(iso).toLocaleString("en-NG", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

// The participant's token lives in localStorage (not the site cookie). Read it as external state:
// false during server render and hydration, then the real value, and kept in sync across tabs.
function subscribeStorage(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

function hasStoredToken(examId: string): boolean {
  try {
    return !!localStorage.getItem(`mock_token_${examId}`);
  } catch {
    return false; // storage blocked (e.g. some private modes)
  }
}

export default function MockLandingPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [exam, setExam] = useState<ExamInfo | null>(null);
  const [error, setError] = useState("");
  const storedToken = useSyncExternalStore(subscribeStorage, () => hasStoredToken(id), () => false);
  const [loggedOut, setLoggedOut] = useState(false);
  const hasToken = storedToken && !loggedOut;

  const [now, setNow] = useState(() => Date.now());
  const countdown = useCountdown(exam ? exam.startsAt : null);
  const endCountdown = useCountdown(exam ? exam.endsAt : null);
  const isLive = exam ? new Date(exam.startsAt).getTime() <= now && new Date(exam.endsAt).getTime() > now : false;
  const isOver = exam ? new Date(exam.endsAt).getTime() <= now : false;

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    apiClient<ExamInfo>(`/api/mock/${id}/info`, { skipAuth: true })
      .then(setExam)
      .catch(() => setError("Exam not found or is not currently active."));
  }, [id]);

  if (error) return (
    <ExamScreen>
      <AuthCard bar="Mock exam">
        <AuthHeading title="Exam not available">{error}</AuthHeading>
        <Link href="/" className="keycap keycap-blue w-full">
          Go to the home page
        </Link>
      </AuthCard>
    </ExamScreen>
  );

  if (!exam) return (
    <ExamScreen>
      <Loader className="h-64" />
    </ExamScreen>
  );

  return (
    <ExamScreen art>
      <AuthCard bar="Mock exam">
        <AuthHeading title={exam.title}>{exam.description}</AuthHeading>

        <dl className="grid grid-cols-3 gap-2 text-center">
          {[
            { label: "questions", value: exam.questionCount },
            { label: "minutes", value: exam.durationMinutes },
            { label: "attempts", value: 2 },
          ].map((s) => (
            <div key={s.label} className="flex flex-col-reverse rounded-xl bg-brand-50 px-2 py-3">
              <dt className="text-sm text-slate-600">{s.label}</dt>
              <dd className="font-display text-3xl font-extrabold tabular-nums">{s.value}</dd>
            </div>
          ))}
        </dl>

        <dl className="mt-5 space-y-1.5">
          <div className="flex justify-between gap-4">
            <dt className="text-slate-600">Starts</dt>
            <dd className="text-right font-semibold">{fmt(exam.startsAt)}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-slate-600">Ends</dt>
            <dd className="text-right font-semibold">{fmt(exam.endsAt)}</dd>
          </div>
        </dl>

        <div className="my-6">
          {isOver ? (
            <p className="rounded-xl bg-slate-100 px-4 py-3 font-semibold">This exam has ended.</p>
          ) : isLive ? (
            <p className="flex flex-wrap items-center justify-between gap-x-4 rounded-xl bg-mint-100 px-4 py-3 text-mint-900">
              <strong>The exam is open</strong>
              {endCountdown !== null && <span className="tabular-nums">Closes in {fmtCountdown(endCountdown)}</span>}
            </p>
          ) : (
            countdown !== null && (
              <p className="flex flex-wrap items-baseline justify-between gap-x-4 rounded-xl bg-[#ffe9bf] px-4 py-3">
                <span className="font-semibold">Starts in</span>
                <span className="font-display text-3xl font-extrabold tabular-nums">{fmtCountdown(countdown)}</span>
              </p>
            )
          )}
        </div>

        <div className="grid gap-2.5">
          {!isOver &&
            (hasToken ? (
              <button type="button" onClick={() => router.push(`/mock/${id}/subjects`)} className="keycap keycap-blue">
                Enter exam
              </button>
            ) : (
              <>
                <Link href={`/mock/${id}/login`} className="keycap keycap-blue">
                  Log in
                </Link>
                <Link href={`/mock/${id}/register`} className="keycap keycap-gold">
                  Register (first time)
                </Link>
              </>
            ))}
          <Link href={`/mock/${id}/leaderboard`} className={isOver ? "keycap keycap-blue" : `mt-2 text-center ${AUTH_LINK}`}>
            {isOver ? "See the final leaderboard" : "See the leaderboard"}
          </Link>
          {hasToken && (
            <button
              type="button"
              onClick={() => {
                localStorage.removeItem(`mock_token_${id}`);
                setLoggedOut(true);
              }}
              className="mt-1 justify-self-center text-sm font-semibold text-slate-600 underline underline-offset-4 hover:text-slate-900"
            >
              Log out
            </button>
          )}
        </div>
      </AuthCard>
    </ExamScreen>
  );
}
