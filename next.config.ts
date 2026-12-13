import type { NextConfig } from "next";

import {
  PAGE_HEADER_SOURCE,
  pageSecurityHeaders,
  securityHeaders,
} from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // M12: the service worker must always be revalidated and may control "/".
  async headers() {
    return [
      // M13: security headers on every route.
      {
        source: "/:path*",
        headers: securityHeaders(process.env.NODE_ENV === "production"),
      },
      {
        source: PAGE_HEADER_SOURCE,
        headers: pageSecurityHeaders(process.env.NODE_ENV === "production"),
      },
      {
        source: "/sw.js",
        headers: [
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
          { key: "Service-Worker-Allowed", value: "/" },
          {
            key: "Content-Type",
            value: "application/javascript; charset=utf-8",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
