import { fileURLToPath } from "node:url";

const config = {

  devIndicators: false,
  poweredByHeader: false,
  outputFileTracingRoot: fileURLToPath(new URL("../../..", import.meta.url)),
  experimental: { externalDir: true, cpus: 3 },
};
export default config;
