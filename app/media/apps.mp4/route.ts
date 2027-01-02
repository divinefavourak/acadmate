import { getCloudflareContext } from "@opennextjs/cloudflare";

/**
 * The teaser video, sent in the parts a browser asks for. Cloudflare serves the
 * files in public/ whole and ignores Range, and iPhones refuse to play a video
 * from a server that does that.
 */
const FILE = "/video/apps.mp4";

async function video(request: Request): Promise<Response> {
  const url = new URL(FILE, request.url);
  let assets: { fetch(input: URL): Promise<Response> } | undefined;
  try {
    assets = (getCloudflareContext().env as { ASSETS?: typeof assets }).ASSETS;
  } catch {
    // Not on Cloudflare (next dev): fetch the file over HTTP.
  }
  return assets ? assets.fetch(url) : fetch(url);
}

export async function GET(request: Request): Promise<Response> {
  const source = await video(request);
  if (!source.ok) return new Response(null, { status: 404 });
  const headers: Record<string, string> = {
    "Content-Type": "video/mp4",
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=86400",
  };

  const asked = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "");
  const bytes = await source.arrayBuffer();
  const size = bytes.byteLength;
  if (!asked || (!asked[1] && !asked[2])) {
    return new Response(bytes, { headers: { ...headers, "Content-Length": String(size) } });
  }

  // "500-999", "500-" (to the end) or "-500" (the last 500).
  const start = asked[1] ? Number(asked[1]) : Math.max(0, size - Number(asked[2]));
  const end = asked[1] && asked[2] ? Math.min(Number(asked[2]), size - 1) : size - 1;
  if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  return new Response(bytes.slice(start, end + 1), {
    status: 206,
    headers: { ...headers, "Content-Length": String(end - start + 1), "Content-Range": `bytes ${start}-${end}/${size}` },
  });
}
