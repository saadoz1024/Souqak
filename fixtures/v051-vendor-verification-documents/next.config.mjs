import { fileURLToPath } from "node:url";

// Dependencies come from the repository root; the fixture imports no shared source.
const config = {
  agentRules: false,
  devIndicators: false,
  poweredByHeader: false,
  outputFileTracingRoot: fileURLToPath(new URL("../..", import.meta.url)),
  experimental: { agentUpgrade: false },
};
export default config;
