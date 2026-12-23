import type { NextConfig } from "next";
const config: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  outputFileTracingRoot: process.cwd(),
  experimental: { cpus: 3 },
  // Next serves no folder index. A redirect, so that the start page's own links keep working.
  redirects: async () => [{ source: "/demo-app", destination: "/demo-app/index.html", permanent: false }],
  // No other site may show ours inside its own page, where a person could be led to press our buttons
  // unseen. Nothing of ours is shown in a frame either. The second header is for older browsers.
  headers: async () => [{ source: "/:path*", headers: [
    { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
    { key: "X-Frame-Options", value: "DENY" },
  ] }],
};
export default config;
