"use client";

import { useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { apiClient, ApiError } from "@/lib/api/client";
import { setToken, relayTokenToFrontend, RelayError } from "@/lib/api/auth";
import { AUTH_LINK, AuthCard, AuthHeading, Field, FormError, OrDivider } from "@/app/components/AuthCard";
import { GoogleButton } from "../components/GoogleButton";
import Loader from "@/app/components/Loader";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawCallback = searchParams.get("callbackUrl") ?? "/dashboard";
  // Allow only same-origin paths: must start with / and have no second / or \
  // (blocks //evil.com and /\evil.com browser-normalisation bypasses).
  const callbackUrl = /^\/(?:[^/\\]|$)/.test(rawCallback) ? rawCallback : "/dashboard";

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const data = await apiClient<{ accessToken: string; user: { role: string } }>(
        "/api/auth/login",
        { method: "POST", body: JSON.stringify({ identifier, password }), skipAuth: true, on401: "throw" },
      );

      setToken(data.accessToken);
      await relayTokenToFrontend(data.accessToken);
      window.location.href = data.user.role === "ADMIN" ? "/admin" : callbackUrl;
    } catch (err) {
      setLoading(false);
      if (err instanceof RelayError) {
        setError("Sign-in failed due to a server configuration issue. Please try again later.");
      } else if (err instanceof ApiError && err.status === 401) {
        setError("Those details don’t match an account. Check them and try again.");
      } else {
        setError(err instanceof ApiError ? err.message : "Invalid credentials.");
      }
    }
  }

  return (
    <AuthCard bar="Candidate sign in">
      <AuthHeading title="Welcome back">Pick up where you stopped.</AuthHeading>

      <GoogleButton />
      <OrDivider />

      <form className="space-y-5" onSubmit={handleSubmit}>
        {error && <FormError>{error}</FormError>}

        <Field
          label="Email or phone number"
          type="text"
          autoComplete="username"
          placeholder="jambite@example.com or 08012345678"
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          required
        />

        <Field
          label="Password"
          type="password"
          autoComplete="current-password"
          placeholder="••••••••"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          aside={
            <Link href="/forgot-password" className={AUTH_LINK}>
              Forgot it?
            </Link>
          }
        />

        <button
          type="submit"
          disabled={loading}
          className="keycap keycap-blue w-full"
        >
          {loading ? "Signing in…" : "Sign in"}
        </button>
      </form>

      <p className="mt-6 text-center text-slate-600">
        Don&apos;t have an account?{" "}
        <Link href="/register" className={AUTH_LINK}>
          Create one
        </Link>
      </p>
    </AuthCard>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<AuthCard bar="Candidate sign in"><Loader className="h-96" /></AuthCard>}>
      <LoginForm />
    </Suspense>
  );
}
