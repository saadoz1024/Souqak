import { fileURLToPath } from "node:url";

const config = {
  agentRules: false,
  devIndicators: false,
  poweredByHeader: false,
  outputFileTracingRoot: fileURLToPath(new URL("../..", import.meta.url)),
  experimental: { agentUpgrade: false },
};
export default config;
