"use client";

import { apiClient } from "@/lib/api/client";

// Web Push in the browser: the service worker is public/sw.js, the server side
// is acadmate-api's PushService. The browser permission prompt is only ever
// shown from enablePush(), which callers run from a button press.

export type PushState =
  | "unsupported" // no service worker / PushManager (old browser, in-app webview)
  | "ios-install" // iPhone/iPad Safari: push only works once added to the Home Screen
  | "server-off" // the API has no VAPID keys
  | "denied" // the student blocked notifications for this site
  | "off"
  | "on";

const SW_URL = "/sw.js";

function isIos() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
}

function supported() {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

function urlBase64ToUint8Array(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(padded);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

let keyPromise: Promise<string | null> | null = null;
function publicKey() {
  keyPromise ??= apiClient<{ publicKey: string | null }>("/api/push/public-key", { skipAuth: true })
    .then((r) => r.publicKey)
    .catch(() => {
      keyPromise = null; // try again next time
      return null;
    });
  return keyPromise;
}

/** This browser's subscription, without registering a worker or prompting. */
async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration(SW_URL);
  return (await reg?.pushManager.getSubscription()) ?? null;
}

async function saveOnServer(sub: PushSubscription) {
  // Only these fields: toJSON() also has expirationTime, and the API rejects
  // properties its DTO doesn't declare (forbidNonWhitelisted).
  const { endpoint, keys } = sub.toJSON();
  await apiClient("/api/push/subscriptions", {
    method: "POST",
    body: JSON.stringify({ endpoint, keys: { p256dh: keys?.p256dh, auth: keys?.auth } }),
    on401: "throw",
  });
}

let synced = false;

/**
 * Where push stands in this browser. When it's on, it also re-sends the
 * subscription once per page load: that re-links it if someone else signed in
 * on this device, and restores it if the server had dropped it.
 */
export async function getPushState(): Promise<PushState> {
  if (!supported()) return isIos() && !isStandalone() ? "ios-install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  const sub = await currentSubscription().catch(() => null);
  if (sub && Notification.permission === "granted") {
    if (!synced) {
      synced = true;
      saveOnServer(sub).catch(() => {
        synced = false;
      });
    }
    return "on";
  }
  if (!(await publicKey())) return "server-off";
  return "off";
}

/** Asks for permission (call from a click) and subscribes. Returns the new state. */
export async function enablePush(): Promise<PushState> {
  if (!supported()) return getPushState();
  const key = await publicKey();
  if (!key) return "server-off";

  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";

  await navigator.serviceWorker.register(SW_URL, { scope: "/", updateViaCache: "none" });
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  // A subscription made with an old key can't be reused with a new one.
  const sameKey = (s: PushSubscription) => {
    const k = s.options.applicationServerKey;
    if (!k) return true;
    const want = urlBase64ToUint8Array(key);
    const have = new Uint8Array(k);
    return have.length === want.length && have.every((b, i) => b === want[i]);
  };
  if (sub && !sameKey(sub)) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) });
  await saveOnServer(sub);
  synced = true;
  return "on";
}

/** Turns push off here: tells the server, then drops the browser subscription. */
export async function disablePush(): Promise<PushState> {
  if (!supported()) return getPushState();
  const sub = await currentSubscription();
  if (sub) {
    await apiClient("/api/push/subscriptions/remove", {
      method: "POST",
      body: JSON.stringify({ endpoint: sub.endpoint }),
      on401: "throw",
    }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
  synced = false;
  return "off";
}

/**
 * On sign-out, so the next person on this phone doesn't get this student's
 * reminders. Bounded, so a slow network can't hold up signing out. Even if the
 * server call fails, the browser unsubscribe makes the push service answer
 * 410, and the server deletes the row on its next send.
 */
export async function forgetPushOnSignOut(): Promise<void> {
  if (!supported()) return;
  try {
    await Promise.race([disablePush(), new Promise((r) => setTimeout(r, 3000))]);
  } catch {
    // never block sign-out
  }
}
