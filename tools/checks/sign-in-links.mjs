// node tools/app-local.mjs [port] [--dev] tools/checks/sign-in-links.mjs
// Every link on the sign-in page must open a page of this app.
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";

export default async function check({ origin }) {
  const browser = await chromium.launch();
  const shots = process.env.SOUQAK_SHOTS;
  try {
    for (const lang of ["ar", "en"]) for (const width of [1366, 390]) {
      const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 } });
      await context.addCookies([{ name: "souqak-lang", value: lang, url: origin }]);
      const page = await context.newPage();
      await page.goto(origin + "/sign-in?next=" + encodeURIComponent("/factory/home?tab=requests"));
      await expect(page.locator("#email")).toBeVisible();
      if (shots) await page.screenshot({ caret: "initial", fullPage: true, path: `${shots}/sign-in-${lang}-${width}.png` });
      const links = await page.locator("a[href]").evaluateAll(all => [...new Set(all.map(link => link.href))]);
      assert.ok(links.length, "The page has its home link");
      const broken = [];
      for (const link of links) {
        assert.equal(new URL(link).origin, origin);
        const { status } = await fetch(link);
        if (status >= 400) broken.push(`${new URL(link).pathname} ${status}`);
      }
      assert.deepEqual(broken, []);
      await context.close();
      console.log(`Passed sign-in links · ${lang} · ${width}`);
    }
  } finally {
    await browser.close();
  }
}
