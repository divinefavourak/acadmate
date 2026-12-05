import type { NextConfig } from "next";

// Set by the Cloudflare build (open-next.config.ts / the deploy workflow).
const onCloudflare = process.env.ACADMATE_TARGET === "cloudflare";

const nextConfig: NextConfig = {
  /* config options here */
  allowedDevOrigins: ['10.230.215.117'],

  // Vercel resizes next/image for us; Workers would need the paid Images
  // product. The two images (logo, landing art) are small, so serve them as is.
  ...(onCloudflare ? { images: { unoptimized: true } } : {}),

  async headers() {
    return [
      {
        // The push service worker (public/sw.js): never cached, so a fix
        // reaches every student on their next visit.
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },

  async rewrites() {
    return [
      // Past-question sitemaps at the site root (see app/question/sitemap.ts).
      { source: "/sitemap-questions-:id(\\d+).xml", destination: "/question/sitemap/:id.xml" },
    ];
  },
};

export default nextConfig;
