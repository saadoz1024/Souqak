import { fileURLToPath } from "node:url";

// Dependencies are installed at the repository root.
const config = {
  agentRules: false,
  devIndicators: false,
  poweredByHeader: false,
  outputFileTracingRoot: fileURLToPath(new URL("../..", import.meta.url)),
  experimental: { agentUpgrade: false },
};
export default config;
