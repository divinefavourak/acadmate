// A push subscription's endpoint is a URL the browser hands us, and the API
// later POSTs to it. Accepting any URL would let a signed-in user point the
// server at internal addresses (the db or redis containers, say). So only the
// browser vendors' push services are allowed.
const PUSH_HOSTS: (string | RegExp)[] = [
  'fcm.googleapis.com', // Chrome, Edge on Android, Opera, Samsung Internet
  'updates.push.services.mozilla.com', // Firefox
  /^[a-z0-9-]+\.push\.services\.mozilla\.com$/,
  'web.push.apple.com', // Safari, iOS home-screen apps
  /^[a-z0-9-]+\.push\.apple\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/, // Edge on Windows
];

export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.port !== '' || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOSTS.some((h) => (typeof h === 'string' ? h === host : h.test(host)));
}
