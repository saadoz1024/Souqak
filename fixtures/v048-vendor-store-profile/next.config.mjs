import { fileURLToPath } from "node:url";

// externalDir lets this private fixture import the shared Souqak select control.
const config = {
  agentRules: false,
  devIndicators: false,
  poweredByHeader: false,
  outputFileTracingRoot: fileURLToPath(new URL("../..", import.meta.url)),
  experimental: { externalDir: true, agentUpgrade: false },
};
export default config;
