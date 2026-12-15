import assert from "node:assert/strict";

// Use only with the disposable catalog-integration fixture and its owner connection.
export async function checkStorefront(page, origin, admin, lang) {
  const query =
    "/search?q=" + encodeURIComponent(lang === "ar" ? "كوب" : "Cup") + "&min=1";
  const card = page.getByTestId("product-link").first();
  const title = page.getByTestId("product-title");
  const missing = page.getByTestId("unavailable");
  const failures = [];
  async function check(name, work) {
    try {
      await work();
    } catch (error) {
      failures.push(name + " " + error.message.slice(0, 130));
    }
  }
  async function activate(active) {
    await admin.query("UPDATE souqak.stores SET active=$1 WHERE id='open'", [
      active,
    ]);
  }
  async function absent() {
    await missing.waitFor({ timeout: 2500 });
    assert.equal(
      await page
        .locator(
          '[data-testid="product-price"],[data-testid="product-title"],main button',
        )
        .count(),
      0,
    );
  }
  try {
    await check("home", async () => {
      await page.goto(origin);
      assert.deepEqual(
        await page
          .locator('a[href*="product="]')
          .evaluateAll((links) => links.map((a) => a.search)),
        ["?product=sql-cup"],
      );
      assert.equal(await page.locator('footer a[href*="store="]').count(), 0);
    });
    await check("stale click", async () => {
      await page.goto(origin + query);
      await card.waitFor();
      await activate(false);
      await card.click();
      await absent();
      await page.goBack();
      await page.waitForURL(origin + query);
      await page
        .getByTestId("product-link")
        .first()
        .waitFor({ state: "detached" });
    });
    await check("empty", async () => {
      await page.goto(origin);
      assert.equal(
        await page.locator('a[href*="product="],a[href*="store="]').count(),
        0,
      );
      assert.match(
        await page.locator("main").innerText(),
        lang === "ar" ? /لا توجد منتجات/ : /No products/,
      );
    });
    for (const event of ["focus", "Back"]) {
      await check(event, async () => {
        await activate(true);
        await page.goto(origin + query);
        await card.click();
        await title.waitFor();
        if (event === "Back") await page.locator("#footer-shop").click();
        await activate(false);
        if (event === "Back") await page.goBack();
        else
          await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        await absent();
      });
    }
  } finally {
    await activate(true);
  }
  assert.deepEqual(failures, []);
}

// Run after shutting down the disposable database with a detail still open.
export async function checkOutage(page) {
  const target = page.url();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.locator("main [role=alert]").waitFor();
  assert.equal(
    await page
      .locator(
        '[data-testid="product-title"], [data-testid="product-price"], main button',
      )
      .count(),
    0,
  );
  await page.locator("main a").click();
  await page.locator("main [role=alert]").waitFor();
  assert.equal(page.url(), target);
  return async () => {
    await page.locator("main a").click();
    await page.getByTestId("product-title").waitFor();
    assert.equal(page.url(), target);
  };
}
