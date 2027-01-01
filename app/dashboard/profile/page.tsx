"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Loader from "@/app/components/Loader";
import { apiClient, ApiError } from "@/lib/api/client";
import { signOut } from "@/lib/api/auth";
import UserAvatar from "@/app/components/UserAvatar";
import AvatarPicker from "@/app/components/AvatarPicker";
import { PushSettingPanel } from "@/app/components/PushNotifications";
import { useUser } from "@/app/context/UserContext";
import { PremiumBadge } from "@/app/components/PremiumBadge";
import type { AvatarFullConfig } from "react-nice-avatar";
import { premiumDate } from "@/lib/premiumDate";
import { NOT_PICKABLE_CODES, UTME_COMPULSORY_LABELS, UTME_PICKS } from "@/lib/utmeSubjects";

interface UserProfile {
  id: string;
  name: string | null;
  email: string;
  role: string;
  plan?: "FREE" | "PREMIUM";
  premiumUntil?: string | null;
  createdAt?: string;
  studentProfile: {
    id: string;
    age: number | null;
    targetYear: number | null;
    courseChoice: string | null;
    institution: string | null;
    avatarConfig: Record<string, unknown> | null;
    avatarUrl: string | null;
    courseSubjectCombinations: { subjectId: string }[];
  } | null;
}

interface SubjectLite {
  id: string;
  name: string;
  code: string;
}

const CURRENT_YEAR = new Date().getFullYear();
const YEARS = Array.from({ length: 6 }, (_, i) => CURRENT_YEAR + i);

/** Order-free key for comparing two sets of subject picks. */
function picksKey(ids: string[]): string {
  return [...ids].sort().join(",");
}

export default function ProfilePage() {
  const router = useRouter();
  const { refetch: refetchUser } = useUser();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState("");
  const [showAvatarPicker, setShowAvatarPicker] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteEmail, setDeleteEmail] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const [form, setForm] = useState({
    name: "",
    age: "",
    targetYear: "",
    courseChoice: "",
    institution: "",
  });
  const [utmeSubjectIds, setUtmeSubjectIds] = useState<string[]>([]);
  // The picks as loaded or last saved, so an untouched selection isn't re-sent
  // (profiles from before the 3-pick rule may hold 2, which the API still takes).
  const [savedPicksKey, setSavedPicksKey] = useState("");
  const [subjects, setSubjects] = useState<SubjectLite[]>([]);

  useEffect(() => {
    Promise.allSettled([
      apiClient<UserProfile>("/api/users/me"),
      apiClient<{ subjects: SubjectLite[] }>("/api/subjects"),
    ])
      .then(([uRes, sRes]) => {
        const subjectList = sRes.status === "fulfilled" ? (sRes.value.subjects ?? []) : [];
        if (sRes.status === "fulfilled") setSubjects(subjectList);
        // Strip any compulsory subjects persisted by older profiles — the picker
        // only deals with electives now, so they'd otherwise fail backend validation.
        const compulsoryIds = new Set(
          subjectList.filter((s) => NOT_PICKABLE_CODES.includes(s.code)).map((s) => s.id),
        );
        if (uRes.status === "fulfilled") {
          const u = uRes.value;
          setProfile(u);
          setForm({
            name: u.name ?? "",
            age: u.studentProfile?.age ? String(u.studentProfile.age) : "",
            targetYear: u.studentProfile?.targetYear ? String(u.studentProfile.targetYear) : "",
            courseChoice: u.studentProfile?.courseChoice ?? "",
            institution: u.studentProfile?.institution ?? "",
          });
          const picks = (u.studentProfile?.courseSubjectCombinations.map((c) => c.subjectId) ?? [])
            .filter((id) => !compulsoryIds.has(id));
          setUtmeSubjectIds(picks);
          setSavedPicksKey(picksKey(picks));
        }
      })
      .finally(() => setLoading(false));
  }, []);

  function toggleUtmeSubject(id: string) {
    setUtmeSubjectIds((prev) =>
      prev.includes(id)
        ? prev.filter((x) => x !== id)
        : prev.length < UTME_PICKS
        ? [...prev, id]
        : prev,
    );
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    setSuccess(false);

    const ageNum = form.age ? Number(form.age) : undefined;
    if (ageNum !== undefined && (!Number.isInteger(ageNum) || ageNum < 10 || ageNum > 99)) {
      setError("Age must be between 10 and 99.");
      setSaving(false);
      return;
    }
    // Normalize to loaded elective IDs only. If the subject catalog failed to
    // load (subjects empty), we omit utmeSubjectIds entirely below so a transient
    // fetch failure never clears or corrupts the saved combination.
    const subjectsLoaded = subjects.length > 0;
    const electives = subjectsLoaded
      ? utmeSubjectIds.filter((id) => subjects.some((s) => s.id === id && !NOT_PICKABLE_CODES.includes(s.code)))
      : [];
    const picksChanged = picksKey(electives) !== savedPicksKey;
    if (subjectsLoaded && picksChanged && electives.length > 0 && electives.length !== UTME_PICKS) {
      setError(`Pick ${UTME_PICKS} subjects besides English, or clear the selection.`);
      setSaving(false);
      return;
    }

    try {
      const updated = await apiClient<UserProfile>("/api/users/me", {
        method: "PATCH",
        body: JSON.stringify({
          name: form.name || undefined,
          age: ageNum,
          targetYear: form.targetYear ? Number(form.targetYear) : undefined,
          courseChoice: form.courseChoice || undefined,
          institution: form.institution || undefined,
          ...(subjectsLoaded && picksChanged ? { utmeSubjectIds: electives } : {}),
        }),
      });
      setProfile(updated);
      if (subjectsLoaded && picksChanged) setSavedPicksKey(picksKey(electives));
      refetchUser();
      setSuccess(true);
      setTimeout(() => setSuccess(false), 3000);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save profile.");
    } finally {
      setSaving(false);
    }
  }

  async function handleAvatarSave(data: { avatarConfig?: AvatarFullConfig; avatarUrl?: string }) {
    const updated = await apiClient<UserProfile>("/api/users/me", {
      method: "PATCH",
      body: JSON.stringify(data),
    });
    setProfile(updated);
    refetchUser();
    setShowAvatarPicker(false);
  }

  async function handleDeleteAccount() {
    setDeleting(true);
    setDeleteError("");
    try {
      await apiClient("/api/users/me", { method: "DELETE" });
      await signOut();
      router.replace("/");
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : "Failed to delete account.");
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-8">
        <h1 className="text-3xl font-bold tracking-tight">My Profile</h1>
        <Loader className="h-64" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight mb-2">My Profile</h1>
        <p className="text-slate-500 dark:text-slate-400">Update your personal details and UTME targets.</p>
      </div>

      <div className="max-w-xl">
        {/* Avatar section */}
        <div className="glass-panel p-6 rounded-2xl mb-6">
          <h2 className="font-semibold text-lg mb-4">Avatar</h2>
          {showAvatarPicker ? (
            <div>
              <AvatarPicker
                initialConfig={profile?.studentProfile?.avatarConfig}
                initialUrl={profile?.studentProfile?.avatarUrl}
                onSave={handleAvatarSave}
              />
              <button
                onClick={() => setShowAvatarPicker(false)}
                className="mt-4 w-full text-sm text-slate-500 hover:text-slate-300 transition-colors"
              >
                Cancel
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-5">
              <UserAvatar
                avatarConfig={profile?.studentProfile?.avatarConfig}
                avatarUrl={profile?.studentProfile?.avatarUrl}
                name={profile?.name}
                size={72}
              />
              <div>
                <p className="text-sm text-slate-400 mb-2">
                  {profile?.studentProfile?.avatarUrl
                    ? "Custom photo"
                    : profile?.studentProfile?.avatarConfig
                    ? "Generated avatar"
                    : "No avatar set"}
                </p>
                <button
                  onClick={() => setShowAvatarPicker(true)}
                  className="px-4 py-2 bg-slate-700 hover:bg-slate-600 text-white rounded-lg text-sm font-medium transition-colors"
                >
                  Change Avatar
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Account info (read-only) */}
        <div className="glass-panel p-6 rounded-2xl mb-6">
          <h2 className="font-semibold text-lg mb-4">Account</h2>
          <div className="space-y-3">
            <div className="flex justify-between items-center py-2 border-b border-slate-200 dark:border-slate-800">
              <span className="text-sm text-slate-500 dark:text-slate-400">Email</span>
              <span className="text-sm font-medium">{profile?.email}</span>
            </div>
            <div className="flex justify-between items-center py-2 border-b border-slate-200 dark:border-slate-800">
              <span className="text-sm text-slate-500 dark:text-slate-400">Plan</span>
              {profile?.plan === "PREMIUM" ? (
                <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                  <PremiumBadge />
                  {profile.premiumUntil && (
                    <>
                      <span className="text-sm font-medium">until {premiumDate(profile.premiumUntil)}</span>
                      <Link href="/dashboard/upgrade" className="text-sm font-semibold text-brand-600 dark:text-brand-400 hover:underline">
                        Renew
                      </Link>
                    </>
                  )}
                </span>
              ) : (
                <span className="flex items-center gap-3">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    Free
                  </span>
                  <Link href="/dashboard/upgrade" className="text-sm font-semibold text-brand-600 dark:text-brand-400 hover:underline">
                    See Premium
                  </Link>
                </span>
              )}
            </div>
            {profile?.createdAt && (
              <div className="flex justify-between items-center py-2">
                <span className="text-sm text-slate-500 dark:text-slate-400">Member since</span>
                <span className="text-sm font-medium">
                  {new Date(profile.createdAt).toLocaleDateString("en-NG", { month: "long", year: "numeric" })}
                </span>
              </div>
            )}
          </div>
        </div>

        <PushSettingPanel />

        {/* Editable profile form */}
        <form onSubmit={handleSave} className="glass-panel p-6 rounded-2xl space-y-5">
          <h2 className="font-semibold text-lg">Profile Details</h2>

          <div className="space-y-1">
            <label className="text-sm font-medium">Full Name</label>
            <input
              type="text"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="Your full name"
              className="w-full px-4 py-3 rounded-xl bg-white/50 dark:bg-black/50 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500/50 transition-all"
            />
          </div>

          <div className="space-y-1">
            <label className="text-sm font-medium">Age</label>
            <input
              type="number"
              inputMode="numeric"
              min={10}
              max={99}
              value={form.age}
              onChange={(e) => setForm((f) => ({ ...f, age: e.target.value }))}
              placeholder="e.g. 17"
              className="w-full px-4 py-3 rounded-xl bg-white/50 dark:bg-black/50 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500/50 transition-all"
            />
          </div>

          <div className="space-y-1">
            <label className="text-sm font-medium">Target UTME Year</label>
            <select
              value={form.targetYear}
              onChange={(e) => setForm((f) => ({ ...f, targetYear: e.target.value }))}
              className="w-full px-4 py-3 rounded-xl bg-white/50 dark:bg-black/50 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500/50 transition-all"
            >
              <option value="">Select year…</option>
              {YEARS.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-sm font-medium">Course Choice</label>
            <input
              type="text"
              value={form.courseChoice}
              onChange={(e) => setForm((f) => ({ ...f, courseChoice: e.target.value }))}
              placeholder="e.g. Medicine and Surgery"
              className="w-full px-4 py-3 rounded-xl bg-white/50 dark:bg-black/50 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500/50 transition-all"
            />
          </div>

          <div className="space-y-1">
            <label className="text-sm font-medium">Institution</label>
            <input
              type="text"
              value={form.institution}
              onChange={(e) => setForm((f) => ({ ...f, institution: e.target.value }))}
              placeholder="e.g. University of Lagos"
              className="w-full px-4 py-3 rounded-xl bg-white/50 dark:bg-black/50 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500/50 transition-all"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium">Subject Combination</label>
              {utmeSubjectIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setUtmeSubjectIds([])}
                  className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
                >
                  Clear
                </button>
              )}
            </div>
            <p className="text-xs text-slate-500">
              Use of English is compulsory and included automatically. Pick the 3 other subjects you&apos;ll write in JAMB.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {UTME_COMPULSORY_LABELS.map((label) => (
                <span key={label} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-brand-100 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300">
                  <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                  {label}
                </span>
              ))}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {subjects
                .filter((s) => !NOT_PICKABLE_CODES.includes(s.code))
                .map((s) => {
                  const selected = utmeSubjectIds.includes(s.id);
                  const disabled = !selected && utmeSubjectIds.length >= UTME_PICKS;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => toggleUtmeSubject(s.id)}
                      disabled={disabled}
                      className={`px-3 py-2 rounded-lg border text-xs font-medium text-left transition-all disabled:opacity-30 disabled:cursor-not-allowed ${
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

          {error && (
            <div className="px-4 py-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 text-sm">
              {error}
            </div>
          )}

          {success && (
            <div className="px-4 py-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400 text-sm">
              Profile saved successfully!
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="btn-primary w-full disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {saving ? "Saving…" : "Save Profile"}
          </button>
        </form>

        {/* Danger Zone */}
        <div className="mt-6 glass-panel p-6 rounded-2xl border border-red-900/40">
          <h2 className="font-semibold text-lg text-red-400 mb-1">Danger Zone</h2>
          <p className="text-sm text-slate-400 mb-4">Permanently delete your account and all associated data. This cannot be undone.</p>

          {showDeleteConfirm ? (
            <div className="space-y-4">
              <p className="text-sm text-slate-300">
                Type your email address <span className="font-mono text-white">{profile?.email}</span> to confirm:
              </p>
              <input
                type="email"
                value={deleteEmail}
                onChange={(e) => setDeleteEmail(e.target.value)}
                placeholder={profile?.email ?? "your@email.com"}
                className="w-full px-4 py-3 rounded-xl bg-black/50 border border-slate-700 focus:outline-none focus:ring-2 focus:ring-red-500/50 transition-all text-sm"
              />
              {deleteError && (
                <p className="text-sm text-red-400">{deleteError}</p>
              )}
              <div className="flex gap-3">
                <button
                  onClick={handleDeleteAccount}
                  disabled={deleting || deleteEmail !== profile?.email}
                  className="px-4 py-2 bg-red-600 hover:bg-red-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-medium rounded-lg transition-colors"
                >
                  {deleting ? "Deleting…" : "Delete my account"}
                </button>
                <button
                  onClick={() => { setShowDeleteConfirm(false); setDeleteEmail(""); setDeleteError(""); }}
                  disabled={deleting}
                  className="px-4 py-2 bg-slate-700 hover:bg-slate-600 text-slate-300 text-sm font-medium rounded-lg transition-colors"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => setShowDeleteConfirm(true)}
              className="px-4 py-2 bg-red-950/40 hover:bg-red-900/50 border border-red-800 text-red-400 hover:text-red-300 text-sm font-medium rounded-lg transition-colors"
            >
              Delete Account
            </button>
          )}
        </div>

        <div className="mt-4 text-center">
          <Link href="/dashboard" className="text-sm text-slate-500 hover:text-brand-500 transition-colors">
            ← Back to Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
