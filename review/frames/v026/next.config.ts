import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const config: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,

  outputFileTracingRoot: fileURLToPath(new URL("../../..", import.meta.url)),
  experimental: { externalDir: true, cpus: 3 },
};
export default config;
