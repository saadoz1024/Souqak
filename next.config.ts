import type { NextConfig } from "next";
const config: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  outputFileTracingRoot: process.cwd(),
  experimental: { cpus: 3 },
  // Next serves no folder index. A redirect, so that the start page's own links keep working.
  redirects: async () => [{ source: "/demo-app", destination: "/demo-app/index.html", permanent: false }],
};
export default config;
