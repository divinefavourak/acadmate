"use client";

import { useState } from "react";
import Link from "next/link";
import { apiClient, ApiError } from "@/lib/api/client";
import { AUTH_LINK, AuthCard, AuthHeading, Field, FormError } from "@/app/components/AuthCard";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      await apiClient("/api/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email }),
        skipAuth: true,
      });
      setSent(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthCard bar="Reset password">
      {sent ? (
        <div className="space-y-4">
          <div className="w-16 h-16 rounded-full bg-mint-100 flex items-center justify-center">
            <svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-mint-700"><rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>
          </div>
          <h1 className="font-display text-4xl font-extrabold tracking-tight">Check your inbox</h1>
          <p className="text-slate-600">
            If <strong>{email}</strong> is registered, we sent a reset link. It expires in 1 hour.
          </p>
          <Link href="/login" className={AUTH_LINK}>
            ← Back to sign in
          </Link>
        </div>
      ) : (
        <>
          <AuthHeading title="Forgot it?">Enter your email and we’ll send you a link to set a new password.</AuthHeading>

          <form className="space-y-5" onSubmit={handleSubmit}>
            {error && <FormError>{error}</FormError>}

            <Field
          label="Email Address"
          type="email"
          placeholder="jambite@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />

            <button
              type="submit"
              disabled={loading}
              className="keycap keycap-blue w-full"
            >
              {loading ? "Sending…" : "Send the link"}
            </button>
          </form>

          <p className="mt-6 text-center text-slate-600">
            Remembered it?{" "}
            <Link href="/login" className={AUTH_LINK}>
              Sign in
            </Link>
          </p>
        </>
      )}
    </AuthCard>
  );
}
