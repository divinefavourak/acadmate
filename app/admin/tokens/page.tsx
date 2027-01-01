"use client";

import { useEffect, useRef, useState } from "react";
import Loader from "@/app/components/Loader";
import { apiClient, ApiError } from "@/lib/api/client";
import { premiumDate } from "@/lib/premiumDate";

interface Token {
  id: string;
  code: string;
  note: string | null;
  createdAt: string;
  usedAt: string | null;
  revokedAt: string | null;
  usedBy: { id: string; name: string | null; email: string; plan?: "FREE" | "PREMIUM"; premiumUntil?: string | null } | null;
  generatedBy: { id: string; name: string | null } | null;
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });
}

export default function TokensPage() {
  const [tokens, setTokens] = useState<Token[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

  const [grantEmail, setGrantEmail] = useState("");
  const [grantNote, setGrantNote] = useState("");
  const [granting, setGranting] = useState(false);
  // Set when the student still has Premium, so adding another year is a second, deliberate click.
  const [renewOffer, setRenewOffer] = useState<{ email: string; text: string } | null>(null);
  const [grantResult, setGrantResult] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  // Each refresh gets a number and only the latest one is applied. Every
  // token action ends with a fresh refresh, which supersedes any refresh that
  // started before the action (so stale rows can't land after it).
  const loadSeq = useRef(0);
  // Tokens granted on this page. A re-granted token can be older than the
  // newest 50, so it's kept on top across every later refresh (with its
  // current status) to keep its Revoke / Reactivate button reachable.
  const pinned = useRef(new Map<string, Token>());

  function pin(token: Token) {
    pinned.current.set(token.id, token);
  }

  function updatePinned(id: string, change: Partial<Token>) {
    const t = pinned.current.get(id);
    if (t) pinned.current.set(id, { ...t, ...change });
  }

  function loadTokens(newPin?: Token) {
    if (newPin) pin(newPin);
    const seq = ++loadSeq.current;
    return apiClient<{ tokens: Token[]; total: number }>("/api/admin/tokens")
      .then((data) => {
        if (seq !== loadSeq.current) return;
        const list = data.tokens ?? [];
        // A pinned token in the list takes the server's fresh copy.
        for (const t of list) updatePinned(t.id, t);
        const extra = [...pinned.current.values()].filter((p) => !list.some((t) => t.id === p.id));
        setTokens([...extra, ...list]);
        setTotal(data.total ?? 0);
      })
      .catch(() => {
        if (seq === loadSeq.current) setError("Failed to load tokens.");
      });
  }

  useEffect(() => {
    loadTokens().finally(() => setLoading(false));
  }, []);

  async function grant(email: string, renew: boolean) {
    if (!email || granting) return;
    setGranting(true);
    setGrantResult(null);
    setRenewOffer(null);
    try {
      const data = await apiClient<{ user: { email: string; name: string | null }; premiumUntil: string; token: Token }>("/api/admin/tokens/grant", {
        method: "POST",
        body: JSON.stringify({ email, note: grantNote.trim() || undefined, renew: renew || undefined }),
      });
      setGrantResult({
        tone: "ok",
        text: `${data.user.name ? `${data.user.name} (${data.user.email})` : data.user.email} has Premium until ${premiumDate(data.premiumUntil)}. It shows in the list below, where Revoke undoes it.`,
      });
      setGrantEmail("");
      setGrantNote("");
      // Show the granted token now, so it stays reachable even if the
      // refresh below fails.
      setTokens((prev) => [data.token, ...prev.filter((t) => t.id !== data.token.id)]);
      await loadTokens(data.token);
    } catch (err) {
      if (err instanceof ApiError && err.body.error === "ALREADY_PREMIUM") {
        setRenewOffer({ email, text: err.message });
      } else {
        setGrantResult({ tone: "error", text: err instanceof ApiError ? err.message : "Couldn’t grant Premium. Try again." });
      }
    } finally {
      setGranting(false);
    }
  }

  async function handleGenerate() {
    setGenerating(true);
    setError("");
    try {
      const data = await apiClient<{ token: Token }>("/api/admin/tokens", {
        method: "POST",
        body: JSON.stringify({ note: note.trim() || undefined }),
      });
      setTokens((prev) => [data.token as Token, ...prev]);
      setTotal((t) => t + 1);
      void loadTokens();
      setNote("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to generate token.");
    } finally {
      setGenerating(false);
    }
  }

  async function handleDelete(id: string) {
    setBusyId(id);
    try {
      await apiClient(`/api/admin/tokens/${id}`, { method: "DELETE" });
      pinned.current.delete(id);
      setTokens((prev) => prev.filter((t) => t.id !== id));
      setTotal((c) => c - 1);
      void loadTokens();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete token.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRevoke(id: string) {
    setBusyId(id);
    setError("");
    try {
      await apiClient(`/api/admin/tokens/${id}/revoke`, { method: "POST" });
      updatePinned(id, { revokedAt: new Date().toISOString() });
      setTokens((prev) => prev.map((t) => t.id === id ? { ...t, revokedAt: new Date().toISOString() } : t));
      void loadTokens();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to revoke token.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleReactivate(id: string) {
    setBusyId(id);
    setError("");
    try {
      await apiClient(`/api/admin/tokens/${id}/reactivate`, { method: "POST" });
      updatePinned(id, { revokedAt: null });
      setTokens((prev) => prev.map((t) => t.id === id ? { ...t, revokedAt: null } : t));
      void loadTokens();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to reactivate token.");
    } finally {
      setBusyId(null);
    }
  }

  function copyCode(code: string) {
    navigator.clipboard.writeText(code).then(() => {
      setCopyFeedback(code);
      setTimeout(() => setCopyFeedback(null), 2000);
    });
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight mb-2">Access Tokens</h1>
        <p className="text-slate-500 dark:text-slate-400">Grant Premium, or generate access codes for students to redeem.</p>
      </div>

      {/* Grant by email: the usual route after a bank transfer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void grant(grantEmail.trim(), false);
        }}
        className="bg-white dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-4"
      >
        <h2 className="font-semibold text-lg">Grant Premium by email</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          After you&apos;ve checked a student&apos;s receipt on WhatsApp, enter the email in their message. Their
          account gets a year of Premium straight away. No code to send.
        </p>
        <div className="flex gap-3 flex-wrap">
          <input
            type="email"
            required
            value={grantEmail}
            onChange={(e) => {
              setGrantEmail(e.target.value);
              setRenewOffer(null);
            }}
            placeholder="student@example.com"
            aria-label="Student email"
            disabled={granting}
            className="flex-1 min-w-64 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-4 py-2.5 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-brand-500"
          />
          <input
            type="text"
            value={grantNote}
            onChange={(e) => setGrantNote(e.target.value)}
            placeholder="Note (optional, e.g. ₦3,000 Moniepoint 25 Nov)"
            aria-label="Note"
            disabled={granting}
            className="flex-1 min-w-64 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-4 py-2.5 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-brand-500"
          />
          <button
            type="submit"
            disabled={granting || !grantEmail.trim()}
            className="px-5 py-2.5 bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-white text-sm font-semibold rounded-xl transition-colors"
          >
            {granting ? "Granting…" : "Grant Premium"}
          </button>
        </div>
        {renewOffer && (
          <div role="status" className="flex flex-wrap items-center gap-3 text-sm">
            <span>{renewOffer.text} Have they paid for another year?</span>
            <button
              type="button"
              disabled={granting}
              onClick={() => void grant(renewOffer.email, true)}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold hover:border-brand-500 disabled:opacity-50 transition-colors"
            >
              Add another year
            </button>
          </div>
        )}
        {grantResult && (
          <p
            role={grantResult.tone === "error" ? "alert" : "status"}
            className={`text-sm ${grantResult.tone === "ok" ? "text-emerald-600 dark:text-emerald-400" : "text-red-500 dark:text-red-400"}`}
          >
            {grantResult.text}
          </p>
        )}
      </form>

      {/* Generate panel */}
      <div className="bg-white dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-4">
        <h2 className="font-semibold text-lg">Generate New Token</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Each token gives one year of Premium and can only be redeemed once. Share the code with the student after payment.
        </p>
        <div className="flex gap-3 flex-wrap">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note (optional — e.g. John Doe, March 2026)"
            className="flex-1 min-w-64 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-4 py-2.5 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-brand-500"
          />
          <button
            onClick={handleGenerate}
            disabled={generating}
            className="px-5 py-2.5 bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-white text-sm font-semibold rounded-xl transition-colors"
          >
            {generating ? "Generating…" : "Generate Token"}
          </button>
        </div>
        {error && <p className="text-sm text-red-500 dark:text-red-400">{error}</p>}
      </div>

      {/* Token list */}
      <div className="bg-white dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-semibold text-lg">All Tokens</h2>
          <span className="text-sm text-slate-500 dark:text-slate-400">{total} total</span>
        </div>

        {loading ? (
          <Loader className="py-8" />
        ) : tokens.length === 0 ? (
          <p className="text-slate-500 dark:text-slate-400 text-sm text-center py-8">No tokens yet. Generate one above.</p>
        ) : (
          <div className="space-y-3">
            {tokens.map((t) => (
              <div
                key={t.id}
                className={`flex flex-col sm:flex-row sm:items-center gap-3 p-4 rounded-xl border transition-colors ${
                  t.revokedAt
                    ? "border-red-200 bg-red-50 dark:border-red-900/40 dark:bg-red-950/10"
                    : t.usedAt
                    ? "border-slate-200 bg-slate-50 dark:border-slate-700/50 dark:bg-slate-900/30"
                    : "border-slate-200 bg-slate-50 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900/50 dark:hover:border-slate-600"
                }`}
              >
                {/* Code */}
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <button
                    onClick={() => copyCode(t.code)}
                    className="font-mono text-sm font-bold text-brand-600 hover:text-brand-500 dark:text-brand-400 dark:hover:text-brand-300 transition-colors shrink-0"
                    title="Click to copy"
                  >
                    {copyFeedback === t.code ? "Copied!" : t.code}
                  </button>
                  {t.note && (
                    <span className="text-xs text-slate-500 dark:text-slate-400 truncate">{t.note}</span>
                  )}
                </div>

                {/* Status + actions */}
                <div className="flex items-center gap-3 shrink-0 flex-wrap">
                  {t.revokedAt ? (
                    <div className="text-right">
                      <span className="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-700 border border-red-200 dark:bg-red-900/40 dark:text-red-400 dark:border-red-800">
                        Revoked
                      </span>
                      {t.usedBy && (
                        <p className="text-xs text-slate-500 mt-0.5">{t.usedBy.email}</p>
                      )}
                    </div>
                  ) : t.usedAt ? (
                    <div className="text-right">
                      <span className="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-700 border border-emerald-200 dark:bg-emerald-900/40 dark:text-emerald-400 dark:border-emerald-800">
                        Redeemed
                      </span>
                      {t.usedBy && (
                        <p className="text-xs text-slate-500 mt-0.5">
                          {t.usedBy.email}
                          {t.usedBy.premiumUntil &&
                            ` · ${t.usedBy.plan === "PREMIUM" ? "until" : "ended"} ${premiumDate(t.usedBy.premiumUntil)}`}
                        </p>
                      )}
                    </div>
                  ) : (
                    <span className="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-700 border border-amber-200 dark:bg-amber-900/40 dark:text-amber-400 dark:border-amber-800">
                      Unused
                    </span>
                  )}

                  <span className="text-xs text-slate-500">{formatDate(t.createdAt)}</span>

                  {t.revokedAt ? (
                    <button
                      onClick={() => handleReactivate(t.id)}
                      disabled={busyId === t.id}
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold text-emerald-600 border border-emerald-300 hover:bg-emerald-50 dark:text-emerald-400 dark:border-emerald-800 dark:hover:bg-emerald-950/40 disabled:opacity-50 transition-colors"
                      title="Reactivate: gives back the time that was left"
                    >
                      {busyId === t.id ? "…" : "Reactivate"}
                    </button>
                  ) : t.usedAt ? (
                    <button
                      onClick={() => handleRevoke(t.id)}
                      disabled={busyId === t.id}
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold text-red-600 border border-red-300 hover:bg-red-50 dark:text-red-400 dark:border-red-800 dark:hover:bg-red-950/40 disabled:opacity-50 transition-colors"
                      title="Revoke: takes back the time left on this token"
                    >
                      {busyId === t.id ? "…" : "Revoke"}
                    </button>
                  ) : (
                    <button
                      onClick={() => handleDelete(t.id)}
                      disabled={busyId === t.id}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:text-slate-500 dark:hover:text-red-400 dark:hover:bg-red-950/30 disabled:opacity-50 transition-colors"
                      title="Delete token"
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
