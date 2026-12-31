import { endTree } from "./cleanup.mjs";

export function catalogBrowserCleanup(browserServer, browser) {
  return [
    ["the browser closes", async () => {
      // A connected Playwright client owns a WebSocket session on the browser server.
      await browser?.close();
      await browserServer?.close();
    }, 10000],
    // Playwright's close and kill both wait on the same internal cleanup promise.
    ["the browser's processes end", () => endTree(browserServer?.process()), 5000],
  ];
}
