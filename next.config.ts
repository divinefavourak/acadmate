import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  allowedDevOrigins: ['10.230.215.117'],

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
