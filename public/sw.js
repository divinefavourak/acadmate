// Acadmate service worker: push notifications only. It doesn't cache pages or
// work offline, so it can never serve a stale copy of the site.
// Messages come from acadmate-api's PushService as JSON: { title, body, url, tag }.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// Only paths on this site; anything else opens the dashboard.
function safeUrl(url) {
  try {
    const u = new URL(url || "/dashboard", self.location.origin);
    return u.origin === self.location.origin ? u.href : new URL("/dashboard", self.location.origin).href;
  } catch {
    return new URL("/dashboard", self.location.origin).href;
  }
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "Acadmate";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      icon: "/brand/icon-192.png",
      badge: "/brand/icon-192.png",
      tag: data.tag || undefined,
      renotify: Boolean(data.tag),
      data: { url: safeUrl(data.url) },
    }),
  );
});

// Focus an open Acadmate tab and send it to the link, or open a new one.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || safeUrl("/dashboard");
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((tabs) => {
      for (const tab of tabs) {
        if (new URL(tab.url).origin === self.location.origin && "focus" in tab) {
          return tab.focus().then((t) => (t && "navigate" in t ? t.navigate(url) : undefined)).catch(() => self.clients.openWindow(url));
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
