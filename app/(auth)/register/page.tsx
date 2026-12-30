"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { apiClient, ApiError } from "@/lib/api/client";
import { setToken } from "@/lib/api/auth";
import { AUTH_LINK, AuthCard, AuthHeading, Field, FormError, OrDivider } from "@/app/components/AuthCard";
import { GoogleButton } from "../components/GoogleButton";
import { storeReferral } from "@/lib/referral";
import { safePath, storeReturnPath } from "@/lib/returnPath";

const noSubscribe = () => () => {};

/** The ?ref= invite code, remembered for onboarding. Null on the server. */
function useInviteCode() {
  return useSyncExternalStore(
    noSubscribe,
    () => storeReferral(new URLSearchParams(window.location.search).get("ref")),
    () => null,
  );
}

/** The page to return to once signed up. Null on the server. */
function useCallbackUrl() {
  return useSyncExternalStore(
    noSubscribe,
    () => safePath(new URLSearchParams(window.location.search).get("callbackUrl")),
    () => null,
  );
}

export default function RegisterPage() {
  const router = useRouter();
  const invited = useInviteCode();
  const callbackUrl = useCallbackUrl();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      await apiClient("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({ name, email, phone: phone.trim() || undefined, password }),
        skipAuth: true,
      });

      const data = await apiClient<{ accessToken: string }>(
        "/api/auth/login",
        { method: "POST", body: JSON.stringify({ identifier: email, password }), skipAuth: true },
      );

      setToken(data.accessToken);
      storeReturnPath(callbackUrl);
      router.push("/onboarding");
      router.refresh();
    } catch (err) {
      setLoading(false);
      setError(err instanceof ApiError ? err.message : "Registration failed. Please try again.");
    }
  }

  return (
    <AuthCard bar="Candidate registration">
      <AuthHeading title="Take your seat">Free past questions, CBT practice and study help.</AuthHeading>

      {invited && (
        <p role="status" className="mb-5 rounded-xl bg-mint-100 px-4 py-3 text-mint-900">
          A friend invited you. Sign up and finish setting up your account, and they get bonus questions.
        </p>
      )}

      <GoogleButton />

      <OrDivider />

      <form className="space-y-5" onSubmit={handleSubmit}>
        {error && <FormError>{error}</FormError>}

        <Field
          label="Full name"
          autoComplete="name"
          type="text"
          placeholder="John Doe"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
        <Field
          label="Email"
          type="email"
          autoComplete="email"
          placeholder="jambite@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <Field
          label="Phone number (optional)"
          type="tel"
          autoComplete="tel"
          placeholder="08012345678"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          hint="You can use this to sign in instead of your email."
        />
        <Field
          label="Password"
          type="password"
          placeholder="••••••••"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          minLength={6}
          autoComplete="new-password"
          hint="At least 6 characters."
        />

        <button
          type="submit"
          disabled={loading}
          className="keycap keycap-blue w-full"
        >
          {loading ? "Creating account…" : "Create account"}
        </button>
      </form>

      <p className="mt-6 text-center text-slate-600">
        Already have an account?{" "}
        <Link href={callbackUrl ? `/login?callbackUrl=${encodeURIComponent(callbackUrl)}` : "/login"} className={AUTH_LINK}>
          Sign in
        </Link>
      </p>
    </AuthCard>
  );
}
