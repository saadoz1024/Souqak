import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { choose } from "./choose";

test.use({ reducedMotion: "reduce" });
test("same draft discards old suggestions and delayed responses across catalog revisions", async ({
  page,
  context,
  baseURL,
}) => {
  const headers = { Origin: baseURL! };
  const session = await context.request.post("/api/dashboard/session", {
    headers,
  });
  expect(session.status()).toBe(204);
  const publication = await context.request.post("/api/dashboard", {
    headers: {
      ...headers,
      "X-Session-Instance": session.headers()["x-session-instance"],
    },
    data: { action: "vendor.catalog.publish", id: "p1" },
  });
  expect(publication.status()).toBe(200);
  await page.goto("/");
  const input = page.getByTestId("search");
  const list = page.locator("#catalog-suggestions");
  const kitchen = page.locator("select[name=category] option[value=kitchen]");
  await expect(kitchen).toHaveCount(1);
  const prior = await context.request.get("/api/catalog?q=cup");
  expect((await prior.json()).count).toBe(1);
  await input.fill("cup");
  await expect(list).toBeVisible();
  await context.clearCookies();
  await page.evaluate(() => {
    const channel = new BroadcastChannel("souqak-catalog");
    channel.postMessage("refresh");
    channel.close();
  });
  await expect(kitchen).toHaveCount(0);
  await expect(input).toHaveValue("cup");
  await expect(list).toBeHidden();
  await page.route("**/api/catalog?q=cup", (route) =>
    route.fulfill({ response: prior }),
  );
  await input.fill("");
  const stale = page.waitForResponse((r) =>
    r.url().endsWith("/api/catalog?q=cup"),
  );
  await input.fill("cup");
  // The client intentionally discards mismatched bodies at the headers.
  const response = await stale;
  expect(response.status()).toBe(200);
  expect(response.headers()["x-catalog-revision"]).toBe(
    prior.headers()["x-catalog-revision"],
  );
  const current = await context.request.get("/api/catalog?q=cup");
  expect(current.headers()["x-catalog-revision"]).not.toBe(
    response.headers()["x-catalog-revision"],
  );
  expect((await current.json()).count).toBe(0);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await expect(input).toHaveValue("cup");
  await expect(input).toHaveAttribute("aria-expanded", "false");
  await expect(list).toBeHidden();
});
for (const lang of ["ar", "en"]) {
  const ar = lang === "ar";
  const name = ar ? "ساعة آبل الذكية" : "Apple Watch";
  test(
    "typed suggestions use the current category and commit once " + lang,
    async ({ page }, info) => {
      const queries: URLSearchParams[] = [];
      page.on("request", (request) => {
        const url = new URL(request.url());
        if (url.pathname === "/api/catalog") queries.push(url.searchParams);
      });
      await page.goto("/");
      if (!ar) await page.getByTestId("language").click();
      const input = page.getByTestId("search");
      const menu = page.locator("#catalog-suggestions");
      await expect(input).toHaveAttribute("type", "search");
      await expect(input).toHaveRole("combobox");
      await choose(page, "catalog-category", "electronics");
      await input.focus();
      await page.waitForTimeout(350);
      expect(queries).toHaveLength(0);
      const before = await page.evaluate(() => history.length);
      await input.fill("Ap");
      await input.fill("Apple");
      await expect(menu).toBeVisible();
      expect(queries.map((p) => [p.get("q"), p.get("category")])).toEqual([
        ["Apple", "electronics"],
      ]);
      await expect(input).toHaveAttribute("aria-expanded", "true");
      await expect(input).toHaveAttribute(
        "aria-controls",
        "catalog-suggestions",
      );
      const rows = menu.getByRole("option");
      expect(await rows.count()).toBeGreaterThan(1);
      await input.press("ArrowDown");
      await expect(rows.first()).toHaveAttribute("aria-selected", "true");
      await expect(input).toHaveAttribute(
        "aria-activedescendant",
        (await rows.first().getAttribute("id"))!,
      );
      await expect(input).toBeFocused();
      await expect(input).toHaveValue("Apple");
      await input.press("ArrowUp");
      await expect(rows.last()).toHaveAttribute("aria-selected", "true");
      await expect(rows.last()).toBeInViewport();
      await input.press("Escape");
      await expect(menu).toBeHidden();
      await expect(input).toBeFocused();
      await expect(input).toHaveValue("Apple");
      expect(await page.evaluate(() => history.length)).toBe(before);
      await input.fill(ar ? "ساعة آبل" : "Apple Wa");
      const watch = menu.getByRole("option", { name, exact: true });
      await expect(watch).toBeVisible();
      expect((await watch.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(
        (
          await new AxeBuilder({ page }).include("header .search").analyze()
        ).violations.map((v) => v.id),
      ).toEqual([]);
      if (info.project.name === "phone") await watch.tap();
      else {
        await input.press("ArrowDown");
        await input.press("Enter");
      }
      await expect(page.locator("#item-watch")).toBeVisible();
      expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual({
        category: "electronics",
        q: name,
      });
      await page.goBack();
      await expect(page).toHaveURL("/");
      await expect(input).toBeFocused();
      await expect(menu).toBeHidden();
    },
  );
  test(
    "empty search Escape, Tab, Clear and unhighlighted Enter " + lang,
    async ({ page }) => {
      const applied = "no-such-item";
      await page.goto(
        "/search?q=" + applied + "&category=electronics&min=99.00&sort=rating",
      );
      if (!ar) await page.getByTestId("language").click();
      const input = page.getByTestId("search"),
        menu = page.locator("#catalog-suggestions");
      await expect(page.getByTestId("empty")).toBeVisible();
      await input.fill("Apple");
      await expect(menu).toBeVisible();
      await input.press("Escape");
      await expect(input).toHaveValue(applied);
      await expect(page.locator("#results-title")).toBeFocused();
      await input.fill("Apple");
      await expect(menu).toBeVisible();
      await input.press("ArrowDown");
      await input.press("Tab");
      await expect(menu).toBeHidden();
      await expect(page.getByTestId("search-clear")).toBeFocused();
      await page.getByTestId("search-clear").press("Enter");
      await expect(input).toHaveValue("");
      await expect(input).toBeFocused();
      await input.fill("Apple");
      await expect(menu).toBeVisible();
      await input.press("Enter");
      await expect(page.locator("#item-watch")).toBeVisible();
      expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual({
        q: "Apple",
        category: "electronics",
        min: "99.00",
        sort: "rating",
      });
      await expect(menu).toBeHidden();
    },
  );
}

test("late, failed, hidden and out-of-category reads never replace the draft", async ({
  page,
}) => {
  await page.goto("/");
  const input = page.getByTestId("search"),
    menu = page.locator("#catalog-suggestions");
  let release!: () => void;
  let settled!: () => void;
  const delivered = new Promise<void>((resolve) => {
    settled = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/catalog?*", async (route) => {
    const query = new URL(route.request().url()).searchParams.get("q");
    if (query === "Apple") {
      const response = await route.fetch();
      await gate;
      try {
        await route.fulfill({ response });
      } finally {
        settled();
      }
    } else if (query === "failed") await route.fulfill({ status: 503 });
    else await route.continue();
  });
  const started = page.waitForRequest(
    (r) => new URL(r.url()).searchParams.get("q") === "Apple",
  );
  await input.fill("Apple");
  await started;
  await input.fill("Apple Watch");
  await expect(menu.getByRole("option")).toHaveCount(1);
  release();
  await delivered;
  await expect(menu.getByRole("option")).toHaveCount(1);
  await expect(input).toHaveValue("Apple Watch");
  for (const q of ["failed", "Home game console", "Apple Watch"]) {
    if (q === "Apple Watch") await choose(page, "catalog-category", "pets");
    const response = page.waitForResponse(
      (r) => new URL(r.url()).searchParams.get("q") === q,
    );
    await input.fill(q);
    await response;
    await expect(input).toHaveValue(q);
    await expect(menu).toBeHidden();
    await expect(input).toHaveAttribute("aria-expanded", "false");
  }
});
