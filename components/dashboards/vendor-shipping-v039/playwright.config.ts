// Run: npx playwright test -c components/dashboards/vendor-shipping-v039/playwright.config.ts
import { defineConfig } from "@playwright/test";

const port = Number(process.env.V039_PORT ?? 3939);
export default defineConfig({
  testDir: ".",
  testMatch: "v039.spec.ts",
  outputDir: "../../../test-results/v039",
  workers: 1,
  timeout: 45000,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    channel: "chrome",
    reducedMotion: "reduce",
  },
  webServer: {
    command: "node fixture/serve.mjs",
    url: `http://127.0.0.1:${port}/`,
    reuseExistingServer: false,
  },
});
