import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

type HeldSuggestion = {
  buffered: boolean;
  delivered: boolean;
  release: () => void;
};
declare global {
  interface Window {
    heldDiscountSuggestion?: HeldSuggestion;
  }
}

for (const lang of ["ar", "en"] as const) {
  test(`offer and sale filters preserve the search journey in ${lang}`, async ({
    page,
  }, info) => {
    const ar = lang === "ar";
    const issues: string[] = [];
    page.on("pageerror", (error) => issues.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") issues.push(message.text());
    });

    await page.addInitScript(() => {
      const original = window.fetch.bind(window);
      const state: HeldSuggestion = {
        buffered: false,
        delivered: false,
        release: () => {},
      };
      window.heldDiscountSuggestion = state;
      const held = new Promise<void>((resolve) => {
        state.release = resolve;
      });
      window.fetch = async (input, init) => {
        const url = new URL(String(input), location.href);
        if (
          url.pathname !== "/api/catalog" ||
          url.searchParams.get("q") !== "AirP"
        )
          return original(input, init);
        // Model a response already on its way when abort is signalled.
        const response = await original(input, { ...init, signal: undefined });
        const json = response.json.bind(response);
        response.json = async () => {
          const body = await json();
          state.delivered = true;
          return body;
        };
        state.buffered = true;
        await held;
        return response;
      };
    });
    await page.goto("/?category=electronics&store=apple&sort=price-asc");
    if (!ar) await page.getByTestId("language").click();
    await expect(page.locator("html")).toHaveAttribute(
      "dir",
      ar ? "rtl" : "ltr",
    );
    const quick = page.getByRole("button", {
      name: ar ? "العروض فقط" : "Offers only",
    });
    const links = page.getByTestId("product-link");
    const search = page.getByTestId("search");
    await expect(links).toHaveCount(5);
    await expect(quick).toHaveAttribute("aria-pressed", "false");
    await search.fill("AirP");
    await page.waitForFunction(() => window.heldDiscountSuggestion?.buffered);
    if (info.project.name === "phone") {
      expect((await quick.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await quick.tap();
    } else {
      await quick.focus();
      await quick.press("Enter");
    }
    await expect(page).toHaveURL(/discount=any/);
    await expect(quick).toHaveAttribute("aria-pressed", "true");
    await expect(links).toHaveCount(5);
    await expect(search).toHaveValue("AirP");
    await search.focus();
    await page.evaluate(() => window.heldDiscountSuggestion?.release());
    await page.waitForFunction(() => window.heldDiscountSuggestion?.delivered);
    await expect(search).toHaveAttribute("aria-expanded", "false");

    const toggle = page.getByTestId("filter-switch");
    if (await toggle.isVisible()) await toggle.tap();
    const facet = page.getByRole("group", {
      name: ar ? "الخصم" : "Discount",
      exact: true,
    });
    const any = facet.getByRole("radio", {
      name: ar ? /أي خصم/ : /Any discount/,
    });
    const band = facet.getByRole("radio", {
      name: ar ? /حتى 15%/ : /Up to 15%/,
    });
    const apply = page.getByRole("button", {
      name: ar ? "تطبيق الفلاتر" : "Apply filters",
    });
    await expect(any).toBeChecked();
    await expect(band).toHaveAccessibleName(/4$/);
    if (info.project.name === "phone") {
      const bandRow = band.locator("xpath=..");
      expect((await bandRow.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await bandRow.tap();
      await apply.tap();
    } else {
      await band.focus();
      await band.press("Space");
      await expect(band).toBeFocused();
      await apply.press("Enter");
    }
    await expect(page).toHaveURL(/discount=15/);
    await expect(links).toHaveCount(4);
    await expect(page.getByTestId("result-status")).toContainText("(4)");
    await expect(
      links.filter({ hasText: ar ? /إيربودز/ : /AirPods/ }),
    ).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath("discount-applied.png") });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
    if (await toggle.isVisible()) await toggle.tap();
    await expect(band).toBeChecked();
    expect(
      (await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id),
    ).toEqual([]);
    await page.screenshot({
      path: info.outputPath("discount-facet.png"),
      fullPage: true,
    });

    await page.reload();
    await expect(links).toHaveCount(4);
    const suggestion = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.pathname === "/api/catalog" && url.searchParams.get("q") === "Apple"
      );
    });
    await search.fill("Apple");
    const suggestionResponse = await suggestion;
    expect(new URL(suggestionResponse.url()).searchParams.get("discount")).toBe(
      "15",
    );
    const payload = (await suggestionResponse.json()) as {
      count: number;
      items: { slug: string }[];
    };
    expect(payload.count).toBe(4);
    expect(payload.items.map(({ slug }) => slug)).not.toContain("airpods");
    await search.press("Enter");
    await expect(page).toHaveURL(/q=Apple/);
    await expect(page).toHaveURL(/discount=15/);
    await expect(links).toHaveCount(4);
    await page.goBack();
    await expect(page).not.toHaveURL(/q=Apple/);
    await expect(page).toHaveURL(/discount=15/);
    await page.goForward();
    await expect(page).toHaveURL(/q=Apple/);
    await expect(links).toHaveCount(4);

    await page.locator("#remove-discount").press("Enter");
    await expect(page).not.toHaveURL(/discount=/);
    await expect(page).toHaveURL(/q=Apple/);
    await expect(links).toHaveCount(5);
    await page.goBack();
    await expect(links).toHaveCount(4);
    await page.goForward();
    await expect(links).toHaveCount(5);
    await quick.press("Enter");
    await expect(page).toHaveURL(/discount=any/);
    await quick.press("Enter");
    await expect(page).not.toHaveURL(/discount=/);

    const emptyScope =
      "q=AirPods&category=electronics&sort=price-asc&store=apple&brand=Apple&rating=4.8&max=800";
    await page.goto("/?" + emptyScope + "&discount=15");
    await expect(page.getByTestId("empty")).toBeVisible();
    await expect(quick).toBeHidden();
    await page
      .getByRole("link", {
        name: ar ? /إزالة فلتر حتى 15%/ : /Remove filter Up to 15%/,
      })
      .press("Enter");
    await expect
      .poll(() => new URL(page.url()).search.slice(1))
      .toBe(emptyScope);
    await expect(links).toHaveCount(1);
    await page.goBack();
    await expect(page).toHaveURL(/discount=15$/);
    await expect(page.getByTestId("empty")).toBeVisible();
    await page.getByTestId("reset").press("Enter");
    await expect(page).toHaveURL(/q=AirPods&sort=price-asc$/);
    await expect(links).toHaveCount(1);
    expect(issues).toEqual([]);
  });
}
