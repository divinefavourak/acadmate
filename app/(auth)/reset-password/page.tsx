"use client";

import { useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { apiClient, ApiError } from "@/lib/api/client";
import { AUTH_LINK, AuthCard, AuthHeading, Field, FormError } from "@/app/components/AuthCard";
import Loader from "@/app/components/Loader";

function ResetForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  if (!token) {
    return (
      <div className="space-y-4">
        <p className="text-rose-800">Invalid reset link.</p>
        <Link href="/forgot-password" className={AUTH_LINK}>
          Request a new one
        </Link>
      </div>
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      setError("Passwords don't match.");
      return;
    }
    setError("");
    setLoading(true);

    try {
      await apiClient("/api/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({ token, password }),
        skipAuth: true,
      });
      setDone(true);
      setTimeout(() => router.push("/login"), 2500);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Reset failed. The link may have expired.");
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <div className="space-y-4">
        <div className="w-16 h-16 rounded-full bg-mint-100 flex items-center justify-center">
          <svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-mint-700"><path d="M20 6 9 17l-5-5"/></svg>
        </div>
        <h2 className="font-display text-4xl font-extrabold tracking-tight">Password updated!</h2>
        <p className="text-slate-600">Redirecting you to sign in…</p>
      </div>
    );
  }

  return (
    <>
      <AuthHeading title="Set a new password">At least 6 characters.</AuthHeading>

      <form className="space-y-5" onSubmit={handleSubmit}>
        {error && <FormError>{error}</FormError>}

        <Field
          label="New Password"
          type="password"
          autoComplete="new-password"
          placeholder="••••••••"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          minLength={6}
        />

        <Field
          label="Confirm Password"
          type="password"
          autoComplete="new-password"
          placeholder="••••••••"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          required
          minLength={6}
        />

        <button
          type="submit"
          disabled={loading}
          className="keycap keycap-blue w-full"
        >
          {loading ? "Updating…" : "Save password"}
        </button>
      </form>
    </>
  );
}

export default function ResetPasswordPage() {
  return (
    <AuthCard bar="Reset password">
      <Suspense fallback={<Loader className="h-64" />}>
        <ResetForm />
      </Suspense>
    </AuthCard>
  );
}
