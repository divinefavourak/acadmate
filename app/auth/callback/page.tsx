"use client";

import { useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { apiClient } from "@/lib/api/client";
import { getToken, setToken, removeToken, relayTokenToFrontend, RelayError } from "@/lib/api/auth";
import { afterSignIn, takeReturnPath } from "@/lib/returnPath";

function CallbackHandler() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const role = searchParams.get("role");
    const fragment = window.location.hash.slice(1);
    const params = new URLSearchParams(fragment);
    const accessToken = params.get("token");

    if (!accessToken) {
      // No token in the hash. Under React StrictMode the effect runs twice in
      // dev, and the first run already consumed + stripped the hash — so a
      // missing token here is only a real failure when nothing was captured.
      if (!getToken()) router.replace("/login?error=oauth_failed");
      return;
    }

    // Store the token before stripping the hash so a StrictMode re-invocation
    // sees it in memory (above) instead of flashing an oauth_failed redirect.
    setToken(accessToken);

    // Clear the token from the URL immediately so it doesn't linger in history.
    window.history.replaceState(null, "", window.location.pathname + window.location.search);

    (async () => {
      try {
        await relayTokenToFrontend(accessToken);

        if (role === "ADMIN") {
          window.location.href = afterSignIn(role, takeReturnPath());
          return;
        }

        const me = await apiClient<{ onboardedAt: string | null }>("/api/users/me");
        if (me.onboardedAt) {
          window.location.href = afterSignIn(role, takeReturnPath());
        } else {
          // The return path stays stored: onboarding uses it when they finish.
          // Soft-nav preserves the in-memory token — onboarding layout has no
          // UserProvider to restore it from the cookie on a full-page reload.
          router.replace("/onboarding");
        }
      } catch (err) {
        // Roll back the eagerly-cached token so a failed sign-in leaves no
        // stale, unvalidated auth state in this tab after the redirect.
        removeToken();
        const param = err instanceof RelayError ? "relay_failed" : "oauth_failed";
        router.replace(`/login?error=${param}`);
      }
    })();
  }, [router, searchParams]);

  return (
    <div className="flex items-center justify-center min-h-screen">
      <div className="text-center space-y-3">
        <div className="w-10 h-10 border-2 border-brand-500 border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="text-slate-400 text-sm">Signing you in…</p>
      </div>
    </div>
  );
}

export default function AuthCallbackPage() {
  return (
    <Suspense fallback={
      <div className="flex items-center justify-center min-h-screen">
        <div className="w-10 h-10 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
      </div>
    }>
      <CallbackHandler />
    </Suspense>
  );
}
