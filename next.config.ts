import { existsSync } from "node:fs";
import type { NextConfig } from "next";
const config: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  outputFileTracingRoot: process.cwd(),
  experimental: { cpus: 3 },
  redirects: async () => [
    // A page that answers 404 or 500 names no icon in its first HTML, and the browser then asks for this address by itself.
    { source: "/favicon.ico", destination: "/design/logo.svg", permanent: false },
    // Next serves no folder index. A redirect, so that the start page's own links keep working.
    // Only in a build that has the demo: the product image has none, and there this address must be missing.
    ...(existsSync("public/demo-app/index.html")
      ? [{ source: "/demo-app", destination: "/demo-app/index.html", permanent: false }] : []),
  ],
  // No other site may show ours inside its own page, where a person could be led to press our buttons
  // unseen. Nothing of ours is shown in a frame either. Never add a Content-Security-Policy here:
  // Next would then drop the stricter one that a route writes for itself.
  headers: async () => [{ source: "/:path*", headers: [{ key: "X-Frame-Options", value: "DENY" }] }],
};
export default config;
