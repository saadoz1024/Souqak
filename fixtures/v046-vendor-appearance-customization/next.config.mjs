import { fileURLToPath } from "node:url";

// Trace from the repository root, where the dependencies are installed.
const config = {
  agentRules: false,
  devIndicators: false,
  poweredByHeader: false,
  outputFileTracingRoot: fileURLToPath(new URL("../..", import.meta.url)),
  experimental: { agentUpgrade: false },
};
export default config;
