"use client";

import { useState, useEffect } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { apiClient, ApiError } from "@/lib/api/client";
import { AUTH_LINK, AuthCard, AuthHeading, Field, FormError } from "@/app/components/AuthCard";
import { ExamScreen } from "@/app/components/ExamScreen";

export default function MockLoginPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const justRegistered = searchParams.get("registered") === "1";

  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const token = localStorage.getItem(`mock_token_${id}`);
    if (token) router.replace(`/mock/${id}/exam`);
  }, [id, router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await apiClient<{ accessToken: string; participant: { name: string | null } }>(`/api/mock/${id}/login`, {
        method: "POST",
        skipAuth: true,
        on401: "throw",
        body: JSON.stringify({ phone: phone.trim(), pin }),
      });
      localStorage.setItem(`mock_token_${id}`, res.accessToken);
      router.push(`/mock/${id}/exam`);
    } catch (err) {
      const wrongPin = err instanceof ApiError && err.status === 401;
      setError(err instanceof ApiError && !wrongPin ? err.message : "Login failed. Check your phone number and PIN.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ExamScreen art>
      <AuthCard bar="Mock exam sign in">
        <AuthHeading title="Enter the hall">Use the phone number and PIN you registered with.</AuthHeading>

        {justRegistered && (
          <p role="status" className="mb-5 rounded-xl bg-mint-100 px-4 py-3 text-mint-900">
            You’re registered. Log in to enter the exam.
          </p>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <Field
            label="Phone number"
            required
            type="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="08012345678"
          />
          <Field
            label="4-digit PIN"
            required
            type="password"
            inputMode="numeric"
            maxLength={4}
            pattern="\d{4}"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            placeholder="••••"
          />
          {error && <FormError>{error}</FormError>}
          <button type="submit" disabled={submitting} className="keycap keycap-blue w-full">
            {submitting ? "Logging in…" : "Log in"}
          </button>
        </form>

        <p className="mt-6 text-center text-slate-600">
          Not registered yet?{" "}
          <Link href={`/mock/${id}/register`} className={AUTH_LINK}>
            Register
          </Link>
        </p>
        <p className="mt-3 text-center text-sm">
          <Link href={`/mock/${id}`} className="font-semibold text-slate-600 underline underline-offset-4 hover:text-slate-900">
            Back to exam info
          </Link>
        </p>
      </AuthCard>
    </ExamScreen>
  );
}
