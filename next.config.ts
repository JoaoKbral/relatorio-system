import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Allow docxtemplater and pizzip to run server-side
  serverExternalPackages: ["docxtemplater", "pizzip"],
  async headers() {
    return [
      {
        // No framing (clickjacking), no MIME sniffing of uploads such as
        // signature PNGs, and no full URLs leaked to other sites.
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      {
        // API responses (JSON, PNG, DOCX) are never pages: if one is opened
        // directly, it can run nothing.
        source: "/api/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "default-src 'none'; frame-ancestors 'none'; sandbox" },
        ],
      },
      {
        // Browsers must always check for a new service worker, or a fix to it
        // would only reach phones after the HTTP cache expires.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        ],
      },
    ];
  },
};

export default nextConfig;
