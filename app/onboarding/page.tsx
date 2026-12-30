"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { apiClient, ApiError } from "@/lib/api/client";
import Loader from "@/app/components/Loader";
import AvatarPicker from "@/app/components/AvatarPicker";
import UserAvatar from "@/app/components/UserAvatar";
import { genConfig } from "react-nice-avatar";
import type { AvatarFullConfig } from "react-nice-avatar";
import { clearReferral, readReferral } from "@/lib/referral";
import { afterSignIn, takeReturnPath } from "@/lib/returnPath";
import { DEPARTMENTS, NOT_PICKABLE_CODES, UTME_COMPULSORY_LABELS, UTME_PICKS } from "@/lib/utmeSubjects";

interface Subject {
  id: string;
  name: string;
  code: string;
}

interface MeResponse {
  id: string;
  name: string | null;
  email: string;
  role: string;
  onboardedAt: string | null;
  studentProfile: {
    id: string;
    age: number | null;
    institution: string | null;
    avatarConfig: Record<string, unknown> | null;
    avatarUrl: string | null;
    courseSubjectCombinations: { subjectId: string }[];
  } | null;
}

const TOTAL_STEPS = 3;


export default function OnboardingPage() {
  const router = useRouter();

  const [me, setMe] = useState<MeResponse | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [loading, setLoading] = useState(true);
  const [step, setStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  // Step 1
  const [name, setName] = useState("");
  const [age, setAge] = useState("");
  const [institution, setInstitution] = useState("");

  // Step 2
  const [utmeSubjectIds, setUtmeSubjectIds] = useState<string[]>([]);
  const [department, setDepartment] = useState<string | null>(null);

  // Step 3
  const [avatarConfig, setAvatarConfig] = useState<AvatarFullConfig | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);

  useEffect(() => {
    Promise.allSettled([
      apiClient<MeResponse>("/api/users/me"),
      apiClient<{ subjects: Subject[] }>("/api/subjects"),
    ])
      .then(([meR, sR]) => {
        const subjectList = sR.status === "fulfilled" ? (sR.value.subjects ?? []) : [];
        if (sR.status === "fulfilled") setSubjects(subjectList);
        // Strip any compulsory subjects persisted by older profiles — the picker
        // only deals with electives now, so they'd otherwise fail backend validation.
        const compulsoryIds = new Set(
          subjectList.filter((s) => NOT_PICKABLE_CODES.includes(s.code)).map((s) => s.id),
        );
        if (meR.status === "fulfilled") {
          const user = meR.value;
          setMe(user);
          if (user.onboardedAt) {
            router.replace("/dashboard");
            return;
          }
          setName(user.name ?? "");
          setAge(user.studentProfile?.age ? String(user.studentProfile.age) : "");
          setInstitution(user.studentProfile?.institution ?? "");
          const savedUrl = user.studentProfile?.avatarUrl ?? null;
          // No avatar yet: start from a generated face, the same one the picker
          // shows, so Finish saves what the student sees even if they never tap it.
          setAvatarConfig(
            (user.studentProfile?.avatarConfig as AvatarFullConfig) ?? (savedUrl ? null : genConfig()),
          );
          setAvatarUrl(savedUrl);
          setUtmeSubjectIds(
            (user.studentProfile?.courseSubjectCombinations.map((c) => c.subjectId) ?? [])
              .filter((id) => !compulsoryIds.has(id)),
          );
        }
      })
      .finally(() => setLoading(false));
  }, [router]);

  const otherSubjects = useMemo(
    () => subjects.filter((s) => !NOT_PICKABLE_CODES.includes(s.code)),
    [subjects],
  );

  // Only IDs that map to a loaded elective subject — guards against legacy
  // compulsory IDs or a failed subject fetch leaking into the payload.
  const selectedElectives = useMemo(
    () => utmeSubjectIds.filter((id) => otherSubjects.some((s) => s.id === id)),
    [utmeSubjectIds, otherSubjects],
  );

  function toggleSubject(id: string) {
    setUtmeSubjectIds((prev) =>
      prev.includes(id)
        ? prev.filter((x) => x !== id)
        : prev.length < UTME_PICKS
        ? [...prev, id]
        : prev,
    );
  }

  /** Fills all three picks with a department's combination, when every subject exists. */
  function pickCombo(codes: readonly string[]) {
    const ids = codes.map((code) => otherSubjects.find((s) => s.code === code)?.id);
    if (ids.every((id): id is string => !!id)) setUtmeSubjectIds(ids);
  }

  function validateStep1(): string | null {
    if (!name.trim()) return "Please enter your full name.";
    const ageNum = Number(age);
    if (!Number.isInteger(ageNum) || ageNum < 10 || ageNum > 99) {
      return "Please enter a valid age between 10 and 99.";
    }
    if (!institution.trim()) return "Please enter your target institution.";
    return null;
  }

  function validateStep2(): string | null {
    if (selectedElectives.length !== UTME_PICKS) {
      return `Please pick ${UTME_PICKS} subjects. Use of English is added automatically.`;
    }
    return null;
  }

  function handleNext() {
    setError("");
    const issue = step === 1 ? validateStep1() : step === 2 ? validateStep2() : null;
    if (issue) {
      setError(issue);
      return;
    }
    setStep((s) => Math.min(s + 1, TOTAL_STEPS));
  }

  function handleBack() {
    setError("");
    setStep((s) => Math.max(s - 1, 1));
  }

  async function handleFinish(skipAvatar: boolean) {
    setError("");
    const issue = validateStep1() ?? validateStep2();
    if (issue) {
      setError(issue);
      return;
    }
    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        name: name.trim(),
        age: Number(age),
        institution: institution.trim(),
        utmeSubjectIds: selectedElectives,
      };
      if (!skipAvatar) {
        if (avatarUrl) payload.avatarUrl = avatarUrl;
        else if (avatarConfig) payload.avatarConfig = avatarConfig;
      }
      // A friend's invite code from their link, if this student came through one.
      const referralCode = readReferral();
      if (referralCode) payload.referralCode = referralCode;
      await apiClient("/api/users/me/onboarding", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      clearReferral();
      router.replace(afterSignIn(me?.role ?? null, takeReturnPath()));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save onboarding. Please try again.");
      setSubmitting(false);
    }
  }

  if (loading) {
    return <Loader className="py-24" />;
  }

  return (
    <div className="space-y-8">
      <div className="text-center space-y-3">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
          Let&apos;s set up your account
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          A few quick details so we can tailor your practice.
        </p>

        {/* Progress indicator */}
        <div className="flex items-center justify-center gap-2 pt-2">
          {Array.from({ length: TOTAL_STEPS }, (_, i) => i + 1).map((n) => (
            <span
              key={n}
              className={`h-1.5 rounded-full transition-all ${
                n === step
                  ? "w-8 bg-brand-500"
                  : n < step
                  ? "w-6 bg-brand-500/60"
                  : "w-6 bg-slate-300 dark:bg-slate-700"
              }`}
            />
          ))}
        </div>
        <p className="text-xs text-slate-400">
          Step {step} of {TOTAL_STEPS}
        </p>
      </div>

      <div className="glass-panel p-6 sm:p-8 rounded-3xl">
        {step === 1 && (
          <div className="space-y-5">
            <h2 className="font-semibold text-lg">The basics</h2>

            <div className="space-y-1">
              <label className="text-sm font-medium">Full name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your full name"
                required
                className="w-full px-4 py-3 rounded-xl bg-white/50 dark:bg-black/50 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500/50 transition-all"
              />
            </div>

            <div className="space-y-1">
              <label className="text-sm font-medium">Age</label>
              <input
                type="number"
                inputMode="numeric"
                value={age}
                onChange={(e) => setAge(e.target.value)}
                placeholder="e.g. 17"
                min={10}
                max={99}
                required
                className="w-full px-4 py-3 rounded-xl bg-white/50 dark:bg-black/50 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500/50 transition-all"
              />
            </div>

            <div className="space-y-1">
              <label className="text-sm font-medium">Target institution</label>
              <input
                type="text"
                value={institution}
                onChange={(e) => setInstitution(e.target.value)}
                placeholder="e.g. University of Lagos"
                required
                className="w-full px-4 py-3 rounded-xl bg-white/50 dark:bg-black/50 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500/50 transition-all"
              />
              <p className="text-xs text-slate-500 pt-1">
                The university you&apos;re aiming for.
              </p>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-5">
            <div>
              <h2 className="font-semibold text-lg">Your subjects</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                Use of English is compulsory in JAMB. Pick the 3 other subjects you&apos;ll write: they set your daily challenge and Post-UTME papers.
              </p>
            </div>

            <div className="space-y-2">
              {UTME_COMPULSORY_LABELS.map((label) => (
                <div key={label} className="flex items-center gap-3 p-3 rounded-xl border-2 border-brand-500 bg-brand-50/50 dark:bg-brand-900/20">
                  <div className="shrink-0 w-6 h-6 rounded-full bg-brand-600 flex items-center justify-center">
                    <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </div>
                  <div className="font-semibold text-sm">{label}</div>
                  <span className="ml-auto text-xs font-semibold text-brand-600 dark:text-brand-400 bg-brand-100 dark:bg-brand-900/40 px-2 py-0.5 rounded-full">
                    Compulsory
                  </span>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5">
              <p className="text-sm font-medium">Not sure? Start from your department</p>
              <div className="mt-2.5 flex flex-wrap gap-2" role="group" aria-label="Department">
                {DEPARTMENTS.map((d) => (
                  <button
                    key={d.name}
                    type="button"
                    aria-pressed={department === d.name}
                    onClick={() => setDepartment(department === d.name ? null : d.name)}
                    className={`min-h-10 px-3.5 rounded-full border text-sm font-medium transition-colors ${
                      department === d.name
                        ? "border-brand-600 bg-brand-600 text-white"
                        : "border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600"
                    }`}
                  >
                    {d.name}
                  </button>
                ))}
              </div>
              {department && (
                <div className="mt-3 space-y-2">
                  {DEPARTMENTS.find((d) => d.name === department)?.combos
                    .filter((c) => c.codes.every((code) => otherSubjects.some((s) => s.code === code)))
                    .map((c) => {
                      const names = c.codes.map((code) => otherSubjects.find((s) => s.code === code)?.name);
                      const active = c.codes.every((code) => selectedElectives.some((id) => otherSubjects.find((s) => s.id === id)?.code === code));
                      return (
                        <button
                          key={c.label}
                          type="button"
                          onClick={() => pickCombo(c.codes)}
                          className={`w-full text-left px-3 py-2.5 rounded-xl border-2 transition-colors ${
                            active
                              ? "border-brand-500 bg-brand-50/50 dark:bg-brand-900/20"
                              : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
                          }`}
                        >
                          <span className="block text-sm font-semibold">{c.label}</span>
                          <span className="block text-xs text-slate-500 dark:text-slate-400">English, {names.join(", ")}</span>
                        </button>
                      );
                    })}
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Common choices, not rules: check your course&apos;s requirements in the JAMB brochure. You can change any subject below.
                  </p>
                </div>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between mb-3">
                <span className="text-sm font-medium">
                  {utmeSubjectIds.length >= UTME_PICKS
                    ? `${UTME_PICKS} subjects selected`
                    : `Pick ${UTME_PICKS - utmeSubjectIds.length} more`}
                </span>
                {utmeSubjectIds.length > 0 && (
                  <button
                    onClick={() => setUtmeSubjectIds([])}
                    className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {otherSubjects.map((s) => {
                  const selected = utmeSubjectIds.includes(s.id);
                  const disabled = !selected && utmeSubjectIds.length >= UTME_PICKS;
                  return (
                    <button
                      key={s.id}
                      onClick={() => toggleSubject(s.id)}
                      disabled={disabled}
                      className={`px-3 py-2.5 rounded-xl border-2 text-sm font-medium text-left transition-all disabled:opacity-30 disabled:cursor-not-allowed ${
                        selected
                          ? "border-brand-500 bg-brand-50/50 dark:bg-brand-900/20 text-brand-700 dark:text-brand-300"
                          : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
                      }`}
                    >
                      {s.name}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <div>
              <h2 className="font-semibold text-lg">Pick an avatar</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                Optional — you can also skip and set this later from your profile.
              </p>
            </div>

            <div className="flex justify-center pb-2">
              <UserAvatar
                avatarConfig={avatarConfig as Record<string, unknown> | null}
                avatarUrl={avatarUrl}
                name={name || me?.name}
                size={96}
              />
            </div>

            <AvatarPicker
              initialConfig={avatarConfig as Record<string, unknown> | null}
              initialUrl={avatarUrl}
              // Finish saves the face on screen; no separate Save step.
              hideSave
              onSave={async () => {}}
              onChange={({ avatarConfig: cfg, avatarUrl: url }) => {
                if (url) {
                  setAvatarUrl(url);
                  setAvatarConfig(null);
                } else if (cfg) {
                  setAvatarConfig(cfg);
                  setAvatarUrl(null);
                }
              }}
            />
          </div>
        )}

        {error && (
          <div className="mt-5 px-4 py-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 text-sm">
            {error}
          </div>
        )}

        <div className="mt-6 flex items-center justify-between gap-3">
          {step > 1 ? (
            <button
              onClick={handleBack}
              disabled={submitting}
              className="px-4 py-2.5 rounded-xl text-sm font-medium border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors"
            >
              Back
            </button>
          ) : (
            <span />
          )}

          {step < TOTAL_STEPS ? (
            <button
              onClick={handleNext}
              className="btn-primary flex items-center gap-2"
            >
              Continue
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m9 18 6-6-6-6"/></svg>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                onClick={() => handleFinish(true)}
                disabled={submitting}
                className="px-4 py-2.5 rounded-xl text-sm font-medium text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 disabled:opacity-50 transition-colors"
              >
                Skip avatar
              </button>
              <button
                onClick={() => handleFinish(false)}
                disabled={submitting}
                className="btn-primary disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {submitting ? "Saving…" : "Finish"}
              </button>
            </div>
          )}
        </div>
      </div>

      <p className="text-center text-xs text-slate-400">
        By continuing you agree to our{" "}
        <Link href="/terms" className="underline hover:text-slate-600 dark:hover:text-slate-300">Terms</Link> and{" "}
        <Link href="/privacy" className="underline hover:text-slate-600 dark:hover:text-slate-300">Privacy Policy</Link>.
      </p>

      <p className="text-center text-xs text-slate-400">
        Wrong account?{" "}
        <Link href="/login" className="text-brand-500 hover:text-brand-600 font-medium">
          Sign in again
        </Link>
      </p>
    </div>
  );
}
