"use client";

import { useCallback, useEffect, useState } from "react";
import { disablePush, enablePush, getPushState, type PushState } from "@/lib/push";
import { track } from "@/lib/track";

const DISMISS_KEY = "acadmate:push-prompt-dismissed";

/** What we promise students push is for. Keep in step with PushService. */
const WHAT_YOU_GET =
  "One reminder in the evening when your streak is about to end, and now and then news like new subjects. Nothing else.";

function usePush() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getPushState()
      .then((s) => alive && setState(s))
      .catch(() => alive && setState("unsupported"));
    return () => {
      alive = false;
    };
  }, []);

  const run = useCallback(async (fn: () => Promise<PushState>) => {
    setBusy(true);
    setError(null);
    try {
      const next = await fn();
      setState(next);
      return next;
    } catch {
      setError("That didn’t work. Check your connection and try again.");
      return null;
    } finally {
      setBusy(false);
    }
  }, []);

  return { state, busy, error, enable: () => run(enablePush), disable: () => run(disablePush) };
}

/** On/off switch for the profile page, with a plain answer for every state it can't fix. */
export function PushSettingPanel() {
  const { state, busy, error, enable, disable } = usePush();
  if (state === null || state === "server-off") return null;

  const on = state === "on";
  const canToggle = state === "on" || state === "off";
  const note: Partial<Record<PushState, string>> = {
    unsupported: "This browser can’t show notifications. Chrome or Firefox on Android can.",
    "ios-install":
      "On iPhone, add Acadmate to your Home Screen first (Share, then Add to Home Screen), then open it from there and turn this on.",
    denied:
      "Notifications are blocked for Acadmate in this browser. Allow them in the site settings (the icon next to the address bar), then come back.",
  };

  return (
    <div className="glass-panel p-6 rounded-2xl mb-6">
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold text-lg mb-1">Notifications</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">{note[state] ?? WHAT_YOU_GET}</p>
          {canToggle && (
            <p className="mt-1 text-xs text-slate-500">This setting is for this device only.</p>
          )}
        </div>
        {canToggle && (
          <button
            role="switch"
            aria-checked={on}
            aria-label="Notifications on this device"
            disabled={busy}
            onClick={() =>
              (on ? disable() : enable()).then((s) => s === "on" && track("push_enabled", { from: "profile" }))
            }
            className={`relative shrink-0 mt-1 h-7 w-12 rounded-full transition-colors disabled:opacity-60 ${
              on ? "bg-brand-600" : "bg-slate-300 dark:bg-slate-700"
            }`}
          >
            <span
              className={`absolute top-1 left-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                on ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
        )}
      </div>
      {error && (
        <p role="status" className="mt-3 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Dashboard prompt. Shows only while push is available but off and the
 * student hasn't said "Not now"; the browser prompt waits for their click.
 */
export function PushPromptCard() {
  const { state, busy, error, enable } = usePush();
  // Read once on the client. The server renders null either way (push state
  // starts unknown), so the two can't disagree during hydration.
  const [dismissed, setDismissed] = useState(() => {
    try {
      return typeof window !== "undefined" && localStorage.getItem(DISMISS_KEY) === "1";
    } catch {
      return false; // storage blocked: just show it
    }
  });
  const [justEnabled, setJustEnabled] = useState(false);

  if (justEnabled) {
    return (
      <p role="status" className="glass-panel rounded-2xl px-5 py-4 text-sm text-emerald-700 dark:text-emerald-300">
        Reminders are on. You can turn them off any time on your profile.
      </p>
    );
  }
  if (dismissed || state !== "off") return null;

  function dismiss() {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // storage full or blocked: hidden for this visit only
    }
  }

  return (
    <section
      aria-labelledby="push-prompt-heading"
      className="glass-panel rounded-2xl p-5 sm:p-6 grid gap-4 sm:grid-cols-[1fr_auto] sm:items-center"
    >
      <div className="min-w-0">
        <h2 id="push-prompt-heading" className="font-semibold text-lg mb-1">
          Get a nudge before your streak breaks
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">{WHAT_YOU_GET}</p>
        {error && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
      </div>
      <div className="flex flex-wrap gap-2 sm:justify-end">
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            enable().then((s) => {
              if (s === "on") {
                track("push_enabled", { from: "dashboard" });
                setJustEnabled(true);
              }
              // Blocked at the browser prompt: asking again here can't help.
              if (s === "denied") dismiss();
            })
          }
          className="px-4 py-2 rounded-lg bg-brand-600 text-white font-semibold disabled:opacity-60"
        >
          {busy ? "Turning on…" : "Turn on reminders"}
        </button>
        <button
          type="button"
          onClick={dismiss}
          className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold hover:border-brand-500"
        >
          Not now
        </button>
      </div>
    </section>
  );
}
