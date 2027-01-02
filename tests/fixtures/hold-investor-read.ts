import type { Page } from "@playwright/test";

export async function holdInvestorRead(page: Page, path: string) {
  await page.evaluate(path => {
    const original = window.fetch;
    const root = document.documentElement;
    const hold = new Promise<void>(resolve => {
      root.addEventListener("release-investor-read", () => {
        window.fetch = original;
        resolve();
      }, { once: true });
    });
    window.fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (new URL(url, location.href).pathname !== path) return original(input, init);
      window.fetch = original;
      const response = await original(input, init);
      const json = response.json.bind(response);
      response.json = async () => {
        const data = await json();
        // Let the app's aborted request finish parsing after the newer read commits.
        root.dataset.investorReadHeld = "true";
        await hold;
        return data;
      };
      return response;
    };
  }, path);
  return {
    ready: () => page.waitForFunction(() => document.documentElement.dataset.investorReadHeld === "true"),
    release: () => page.evaluate(async () => {
      const root = document.documentElement;
      root.dispatchEvent(new Event("release-investor-read"));
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      delete root.dataset.investorReadHeld;
    }),
  };
}
