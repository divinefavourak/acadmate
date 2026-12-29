"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ApiError } from "@/lib/api/client";
import { AuthCard, AuthHeading, FormError } from "@/app/components/AuthCard";
import { ExamScreen } from "@/app/components/ExamScreen";
import Loader from "@/app/components/Loader";
import { mockFetch } from "@/lib/api/mockClient";
import { AWAY_GRACE_SECONDS } from "@/app/exam/hooks/useExamGuard";

interface SubjectOptions {
  compulsory: string[];
  electives: string[];
  minElectives: number;
  maxElectives: number;
  // Electives from a prior completed attempt — present on a retake, when the
  // picker is skipped and the same subjects are reused.
  previousElectives: string[] | null;
}

const RULES = [
  "This exam runs in fullscreen. Exiting fullscreen counts as a violation.",
  `Leaving this page for ${AWAY_GRACE_SECONDS} seconds or more (another tab or app) counts as a strike. We try to keep your screen on; if your phone still dims, tap the screen now and then so it doesn't lock.`,
  "You have 2 strikes. Exhausting them auto-submits your exam immediately.",
  "Copying, cutting, and right-clicking are disabled during the exam.",
  "The timer starts the moment you click Begin. It does not pause.",
];

export default function MockSubjectsPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();

  const [options, setOptions] = useState<SubjectOptions | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    const token = localStorage.getItem(`mock_token_${id}`);
    if (!token) { router.replace(`/mock/${id}/login`); return; }

    // Resume straight to the exam if a session is already in progress.
    mockFetch<unknown | null>("/api/mock/sessions/current", id)
      .then((current) => {
        if (current) { router.replace(`/mock/${id}/exam`); return null; }
        return mockFetch<SubjectOptions>("/api/mock/subject-options", id);
      })
      .then((opts) => {
        if (!opts) return;
        setOptions(opts);
        // Retake: reuse the previous attempt's electives (picker is skipped).
        // Otherwise pre-fill when there's nothing to choose (≤2 electives).
        if (opts.previousElectives) setSelected(opts.previousElectives);
        else if (opts.electives.length <= 2) setSelected(opts.electives);
        setLoading(false);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          localStorage.removeItem(`mock_token_${id}`);
          router.replace(`/mock/${id}/login`);
        } else {
          setError("Could not load the exam. Please try again.");
          setLoading(false);
        }
      });
  }, [id, router]);

  const isRetake = !!options?.previousElectives;
  const fixedElectives = (options?.electives.length ?? 0) <= 2 || isRetake;

  function toggle(subject: string) {
    if (!options || fixedElectives) return;
    setSelected((prev) =>
      prev.includes(subject)
        ? prev.filter((s) => s !== subject)
        : prev.length < options.maxElectives
        ? [...prev, subject]
        : prev,
    );
  }

  const canBegin =
    !!options &&
    (isRetake ||
      (selected.length >= options.minElectives && selected.length <= options.maxElectives));

  async function handleBegin() {
    if (!canBegin || starting) return;
    setStarting(true);
    setError("");
    try {
      // Fullscreen is desktop-only — it's unreliable on touch devices and can
      // force rotation, so we skip it there (tab-switch detection still applies).
      const isDesktop = !window.matchMedia("(pointer: coarse)").matches;
      if (isDesktop) await document.documentElement.requestFullscreen().catch(() => {});
      await mockFetch("/api/mock/sessions", id, {
        method: "POST",
        body: JSON.stringify({ subjects: selected }),
      });
      router.push(`/mock/${id}/exam`);
    } catch (err) {
      setStarting(false);
      setError(err instanceof ApiError ? err.message : "Failed to start exam. Please try again.");
    }
  }

  if (loading) return (
    <ExamScreen>
      <Loader className="h-64" />
    </ExamScreen>
  );

  return (
    <ExamScreen>
      <AuthCard bar="Mock exam" wide>
        <AuthHeading title={isRetake ? "Ready for your retake?" : "Choose your subjects"}>
          {isRetake ? (
            "You'll retake the exam with the same subjects as your first attempt."
          ) : (
            <>
              English, Mathematics and General Knowledge are compulsory.{" "}
              {options && options.electives.length > 2
                ? `Pick ${options.minElectives === options.maxElectives ? options.minElectives : `${options.minElectives} to ${options.maxElectives}`} electives.`
                : "Your electives are included automatically."}
            </>
          )}
        </AuthHeading>

        <div className="space-y-6">
          {options && options.compulsory.length > 0 && <SubjectList title="Compulsory" subjects={options.compulsory} />}

          {/* Retake: show the reused electives as locked */}
          {options && isRetake && (options.previousElectives?.length ?? 0) > 0 && (
            <SubjectList title="Your electives" subjects={options.previousElectives!} />
          )}

          {options && !isRetake && options.electives.length > 0 && (
            <div>
              <div className="flex items-baseline justify-between">
                <h2 className="font-semibold">{fixedElectives ? "Electives (included)" : "Electives"}</h2>
                {!fixedElectives && (
                  <span className="text-sm tabular-nums text-slate-600">
                    {selected.length} of {options.maxElectives} picked
                  </span>
                )}
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {options.electives.map((s) => {
                  const isSelected = selected.includes(s);
                  const isDisabled = fixedElectives || (!isSelected && selected.length >= options.maxElectives);
                  return (
                    <button
                      key={s}
                      type="button"
                      onClick={() => toggle(s)}
                      disabled={isDisabled && !isSelected}
                      aria-pressed={isSelected}
                      className={`flex items-center gap-3 rounded-xl border-2 px-3.5 py-3 text-left font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:opacity-50 ${
                        isSelected ? "border-brand-600 bg-brand-50" : "border-slate-300 enabled:hover:border-brand-600"
                      }`}
                    >
                      <span aria-hidden className={`bubble size-5 text-brand-600 ${isSelected ? "bubble-on" : ""}`} />
                      {s}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="rounded-xl bg-[#fff3da] p-4 sm:p-5">
            <h2 className="font-semibold">Before you begin</h2>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 marker:text-[#b9760a]">
              {RULES.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
          </div>

          {error && <FormError>{error}</FormError>}

          <button type="button" onClick={handleBegin} disabled={!canBegin || starting} className="keycap keycap-blue w-full">
            {starting ? "Starting…" : "I understand. Begin exam"}
          </button>
          <p className="text-center text-sm text-slate-600">
            By starting, you agree to complete this exam honestly without assistance.
          </p>
        </div>
      </AuthCard>
    </ExamScreen>
  );
}

/** Subjects that can't be changed, each with its bubble shaded. */
function SubjectList({ title, subjects }: { title: string; subjects: string[] }) {
  return (
    <div>
      <h2 className="font-semibold">{title}</h2>
      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
        {subjects.map((s) => (
          <li key={s} className="flex items-center gap-2">
            <span aria-hidden className="bubble bubble-on size-5 text-brand-600" />
            {s}
          </li>
        ))}
      </ul>
    </div>
  );
}
