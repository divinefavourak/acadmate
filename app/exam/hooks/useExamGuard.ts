"use client";

import { useState, useEffect, useRef, useCallback, useSyncExternalStore } from "react";

const MAX_STRIKES = 2;
/** Leaving the page for less than this is forgiven (see the visibility effect). */
export const AWAY_GRACE_SECONDS = 15;
const AWAY_GRACE_MS = AWAY_GRACE_SECONDS * 1000;

// Keyboard Lock API (Chrome and Edge on desktop). In fullscreen the browser
// normally takes Esc for itself and leaves fullscreen before the page sees the
// key, which the guard then counts as a strike. Locking Esc while fullscreen
// sends a tap to the page instead (so it can close the submit dialog) and makes
// leaving fullscreen a deliberate press-and-hold. Firefox and Safari don't
// support it, so there Esc still exits fullscreen as before.
type KeyboardLock = { lock?: (keys?: string[]) => Promise<void>; unlock?: () => void };
const keyboardApi = () => (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard;
function lockEscape() {
  keyboardApi()?.lock?.(["Escape"]).catch(() => {});
}
function unlockKeys() {
  try {
    keyboardApi()?.unlock?.();
  } catch {
    // Not supported: nothing was locked.
  }
}

// Fullscreen is browser state the page doesn't own, so it's read with useSyncExternalStore rather
// than copied into React state from an effect. Safari still uses the webkit-prefixed names.
function inFullscreen(): boolean {
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  return !!(document.fullscreenElement ?? doc.webkitFullscreenElement);
}

function subscribeFullscreen(onChange: () => void) {
  document.addEventListener("fullscreenchange", onChange);
  document.addEventListener("webkitfullscreenchange", onChange);
  return () => {
    document.removeEventListener("fullscreenchange", onChange);
    document.removeEventListener("webkitfullscreenchange", onChange);
  };
}

export type ViolationType = "tab" | "fullscreen";

/** Strikes already given in this session, from an earlier load of the page. */
function readStrikes(storageKey: string | undefined): number {
  if (!storageKey || typeof window === "undefined") return 0;
  try {
    const n = Number(localStorage.getItem(storageKey));
    return Number.isInteger(n) && n > 0 ? Math.min(n, MAX_STRIKES) : 0;
  } catch {
    return 0;
  }
}

export interface StrikeWarning {
  type: ViolationType;
  strike: number;
  isFinal: boolean;
}

export function useExamGuard(
  enabled: boolean,
  onAutoSubmit: () => void,
  options?: {
    requireFullscreen?: boolean;
    /**
     * Where this session's strike count is kept (localStorage), so reloading
     * the page or reopening it in a new tab doesn't reset strikes to 0.
     */
    storageKey?: string;
  },
) {
  // Fullscreen enforcement is unreliable on mobile (the API drops fullscreen on
  // scroll/keyboard and can force rotation), so callers disable it on touch
  // devices and rely on tab-switch detection alone. Defaults to true for desktop.
  const requireFullscreen = options?.requireFullscreen ?? true;
  const storageKey = options?.storageKey;
  // Strikes so far, for the session named by storageKey. The key can arrive
  // after the first render (the mock page learns its session id from the
  // API), so a new key re-reads its stored count during render.
  const [strikeState, setStrikeState] = useState(() => ({ key: storageKey, count: readStrikes(storageKey) }));
  let strikes = strikeState.count;
  if (strikeState.key !== storageKey) {
    strikes = readStrikes(storageKey);
    setStrikeState({ key: storageKey, count: strikes });
  }
  const [warning, setWarning] = useState<StrikeWarning | null>(null);
  const isFullscreen = useSyncExternalStore(subscribeFullscreen, inFullscreen, () => false);

  const strikesRef = useRef(0);
  const dedupeRef = useRef(false);
  // When the last strike was issued, so one absence never costs two strikes.
  const lastStrikeAtRef = useRef(0);
  const doneRef = useRef(false);
  // Only penalise after the user has actually entered fullscreen at least once
  const fullscreenEverRef = useRef(false);
  const onAutoSubmitRef = useRef(onAutoSubmit);
  useEffect(() => { onAutoSubmitRef.current = onAutoSubmit; }, [onAutoSubmit]);

  const requestFullscreen = useCallback(() => {
    if (document.fullscreenElement) return;
    document.documentElement.requestFullscreen().catch(() => {});
  }, []);

  // Leaves fullscreen after the exam is over (e.g. on submit). Marks the guard
  // done first so the resulting fullscreenchange doesn't count as a violation.
  const exitFullscreen = useCallback(() => {
    doneRef.current = true;
    unlockKeys();
    const doc = document as Document & {
      webkitFullscreenElement?: Element;
      webkitExitFullscreen?: () => void;
    };
    try {
      if (document.exitFullscreen && document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      } else if (doc.webkitExitFullscreen && doc.webkitFullscreenElement) {
        doc.webkitExitFullscreen();
      }
    } catch {
      // Fullscreen may already be gone — nothing to do.
    }
  }, []);

  const issueStrike = useCallback((type: ViolationType) => {
    if (!enabled || doneRef.current || dedupeRef.current) return;
    // Dedupe: simultaneous fullscreenchange + visibilitychange counts as one event
    dedupeRef.current = true;
    setTimeout(() => { dedupeRef.current = false; }, 1500);
    lastStrikeAtRef.current = Date.now();

    // The ref covers strikes issued before this render saw the last one.
    const strike = Math.max(strikesRef.current, strikes) + 1;
    strikesRef.current = strike;
    const isFinal = strike >= MAX_STRIKES;

    setStrikeState({ key: storageKey, count: strike });
    setWarning({ type, strike, isFinal });
    if (storageKey) {
      try {
        localStorage.setItem(storageKey, String(strike));
      } catch {
        // Storage blocked (private mode): strikes still count for this page.
      }
    }

    if (isFinal) {
      doneRef.current = true;
      setTimeout(() => onAutoSubmitRef.current(), 2000);
    }
  }, [enabled, storageKey, strikes]);

  // On enable: if already in fullscreen (entered via briefing button), mark it;
  // otherwise request it now.
  useEffect(() => {
    if (!enabled || !requireFullscreen) return;
    if (inFullscreen()) {
      fullscreenEverRef.current = true;
      lockEscape();
    } else {
      requestFullscreen();
    }
  }, [enabled, requestFullscreen, requireFullscreen]);

  // Track fullscreen state
  useEffect(() => {
    if (!enabled || !requireFullscreen) return;
    const onChange = () => {
      if (inFullscreen()) {
        fullscreenEverRef.current = true;
        lockEscape();
      } else {
        unlockKeys();
        if (fullscreenEverRef.current) issueStrike("fullscreen");
      }
    };
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("webkitfullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("webkitfullscreenchange", onChange);
      unlockKeys();
    };
  }, [enabled, issueStrike, requireFullscreen]);

  // Track tab visibility. On phones the page also goes hidden for things that
  // aren't cheating: a notification pulled down, a glance at the clock, the
  // screen dimming. So a short absence is forgiven and the strike is judged on
  // return, from how long the page was away. Timers are frozen in hidden pages
  // on phones, so the time is measured, not counted down.
  useEffect(() => {
    if (!enabled) return;
    let hiddenAt: number | null = document.hidden ? Date.now() : null;
    const onChange = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
        return;
      }
      if (hiddenAt === null) return;
      const away = Date.now() - hiddenAt;
      // A desktop browser leaves fullscreen as the tab is hidden, and that
      // already cost a strike (fired just before or after hiding, hence the
      // slack). The same absence must not cost a second one on return.
      const struckThisAbsence = lastStrikeAtRef.current >= hiddenAt - 1500;
      hiddenAt = null;
      if (away >= AWAY_GRACE_MS && !struckThisAbsence) issueStrike("tab");
    };
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, [enabled, issueStrike]);

  // Keep the screen on while the exam runs. Without it a phone locks after
  // 30 s or so of reading, the page goes hidden, and the student is struck
  // for reading slowly. The browser drops the lock whenever the page is
  // hidden, so it is taken again on every return.
  useEffect(() => {
    if (!enabled) return;
    // Every lock taken, in case two requests overlap across a hide and return.
    const sentinels = new Set<WakeLockSentinel>();
    let cancelled = false;
    const acquire = async () => {
      if (cancelled || document.hidden || !("wakeLock" in navigator)) return;
      try {
        const sentinel = await navigator.wakeLock.request("screen");
        if (cancelled) {
          void sentinel.release().catch(() => {});
          return;
        }
        sentinels.add(sentinel);
        sentinel.addEventListener("release", () => sentinels.delete(sentinel));
      } catch {
        // Refused (battery saver, unsupported, not a secure context): the
        // grace period above still forgives short absences.
      }
    };
    const onVisible = () => { if (!document.hidden) void acquire(); };
    void acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      for (const s of sentinels) void s.release().catch(() => {});
      sentinels.clear();
    };
  }, [enabled]);

  const dismissWarning = useCallback(() => {
    setWarning(null);
    if (requireFullscreen) requestFullscreen();
  }, [requestFullscreen, requireFullscreen]);

  return { strikes, warning, isFullscreen, dismissWarning, requestFullscreen, exitFullscreen };
}
