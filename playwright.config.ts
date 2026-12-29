import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.ts",
  testIgnore: "**/investor-browser-back.spec.ts",
  workers: 1,
  timeout: 45000,
  expect: { timeout: 7000 },
  use: {
    baseURL: process.env.SOUQAK_DASHBOARD_ORIGIN ?? "http://127.0.0.1:3142",
    channel: "chrome",
    reducedMotion: "reduce",
  },
  projects: [
    {
      name: "desktop",
      testIgnore: ["**/investor-browser-back.spec.ts", "**/investor-history-focus.spec.ts"],
      use: { viewport: { width: 1366, height: 900 } },
    },
    {
      name: "phone",
      grepInvert: /INV-015 desktop behavior/,
      use: {
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
});
