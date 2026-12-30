// The page to go back to after signing in, from ?callbackUrl=. Kept in the tab
// so it survives the Google round trip and, for new accounts, onboarding.

const KEY = "acadmate_return";
const MAX_AGE_MS = 60 * 60 * 1000;
const BASE = "http://site.invalid";

/** A path on this site, or null for anything a browser could read as another site. */
export function safePath(raw: string | null | undefined): string | null {
  if (!raw?.startsWith("/")) return null;
  try {
    // Parsed the way the browser will: it drops tabs and newlines and reads \ as /,
    // and "/.//evil.com" only becomes "//evil.com" once resolved.
    const url = new URL(raw, BASE);
    if (url.origin !== BASE || url.pathname.startsWith("//")) return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

/** Call as sign-in starts. With no usable path it clears one left by an earlier try. */
export function storeReturnPath(raw: string | null | undefined) {
  const path = safePath(raw);
  try {
    if (path) sessionStorage.setItem(KEY, JSON.stringify({ path, at: Date.now() }));
    else sessionStorage.removeItem(KEY);
  } catch {
    // Storage blocked: they land on their home page instead.
  }
}

/** The stored path, once: reading it clears it. */
export function takeReturnPath(): string | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as { path?: string; at?: number } | null;
    sessionStorage.removeItem(KEY);
    if (!saved?.at || Date.now() - saved.at > MAX_AGE_MS) return null;
    return safePath(saved.path);
  } catch {
    return null;
  }
}

/** Where a signed-in user goes: the page they came from, or their home page. */
export function afterSignIn(role: string | null, raw: string | null | undefined): string {
  const home = role === "ADMIN" ? "/admin" : "/dashboard";
  const path = safePath(raw);
  // Onboarding is a step on the way, never the destination.
  if (!path || /^\/onboarding(?![\w-])/.test(path)) return home;
  // Students get a bare 403 from admin pages.
  if (role !== "ADMIN" && /^\/admin(?![\w-])/.test(path)) return home;
  return path;
}
