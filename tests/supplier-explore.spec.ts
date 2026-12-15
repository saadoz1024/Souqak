import { expect, test, type Locator, type Page } from "@playwright/test";

const route = "/supplier/home?tab=factories";

test("a temporary failure retries only the factory read and denial exposes no profiles", async ({ page }) => {
  let reads = 0;
  await page.route("**/api/dashboard", request => {
    const command = request.request().postDataJSON();
    if (command.action !== "supplier.factories.read") return request.continue();
    expect(command).toEqual({ action: "supplier.factories.read" });
    return request.fulfill({ status: ++reads === 1 ? 503 : 404, json: null });
  });
  await page.goto(route);
  const directory = page.getByTestId("supplier-explore");
  const retry = directory.getByRole("button", { name: "إعادة المحاولة" });
  await retry.press("Enter");
  await expect(directory.getByRole("alert")).toHaveText("هذا المحتوى غير متاح.");
  await expect(directory.getByRole("alert")).toBeFocused();
  await expect(directory.getByTestId("factory-card")).toHaveCount(0);
  await expect(directory.getByRole("searchbox")).toHaveCount(0);
  expect(reads).toBe(2);
});

test("an authorized empty directory has no filters or fabricated cards", async ({ page }) => {
  await page.route("**/api/dashboard", request => {
    if (request.request().postDataJSON().action !== "supplier.factories.read") return request.continue();
    return request.fulfill({ json: { illustrative: true, items: [] } });
  });
  await page.goto(route);
  const directory = page.getByTestId("supplier-explore");
  await expect(directory.getByRole("status")).toHaveText("لا توجد مصانع لعرضها.");
  await expect(directory.getByRole("button")).toHaveCount(0);
  await expect(directory.getByRole("searchbox")).toHaveCount(0);
});

async function checkLayout(page: Page, area: Locator) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await area.locator("button:visible, input:visible").evaluateAll(nodes =>
    nodes.every(node => {
      const rect = node.getBoundingClientRect();
      return rect.width >= 44 && rect.height >= 44;
    })
  )).toBe(true);
}

for (const viewport of [{width:320,height:844}, { width: 390, height: 844 }, { width: 1366, height: 900 }]) {
  for (const lang of ["ar", "en"] as const) {
    test.describe(`factory discovery for suppliers · ${lang} · ${viewport.width}`, () => {
      test.use({ viewport });

      test("search, combine filters, reset and inspect an authorized profile", async ({ page }, info) => {
        const errors: string[] = [];
        page.on("pageerror", error => errors.push(error.message));
        await page.goto(route);
        const directory = page.getByTestId("supplier-explore");
        if (lang === "en") await page.getByTestId("language").click();
        await expect(directory).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
        await expect(directory.locator("h1")).toHaveText(lang === "ar" ? "المصانع" : "Factories");
        const cards = directory.getByTestId("factory-card");
        await expect(cards.first()).toBeVisible();
        const total = await cards.count();
        const name = await cards.first().getByRole("heading").innerText();
        const city = await cards.first().getByTestId("factory-city").innerText();
        const query = directory.getByRole("searchbox");
        const toggle = directory.getByTestId("factory-filter-toggle");
        const phone=viewport.width<=390;
        await page.evaluate(()=>document.fonts.ready);
        if(phone) {
          await expect(cards.first().getByRole("heading")).toBeInViewport({ratio:1});
          await expect(query).toHaveAccessibleName(lang==="ar"?"ابحث باسم المصنع أو المدينة أو المنتج أو التخصص":"Search by factory, city, product or capability");
          expect(await query.evaluate(input=>{
            const node=input as HTMLInputElement;
            const ctx=document.createElement("canvas").getContext("2d")!;
            const style=getComputedStyle(node);
            ctx.font=style.font;
            return ctx.measureText(node.placeholder).width <= node.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
          })).toBe(true);
          await expect(toggle).toHaveAttribute("aria-expanded","false");
          await checkLayout(page,directory);
          await page.screenshot({path:info.outputPath("factories-"+lang+"-"+viewport.width+".png")});
          await toggle.press("Enter");
          await expect(toggle).toHaveAttribute("aria-expanded","true");
          await page.keyboard.press("Tab");
          await expect(directory.getByTestId("factory-cities").getByRole("button").first()).toBeFocused();
          await page.keyboard.press("Escape");
          await expect(toggle).toBeFocused();
          await expect(toggle).toHaveAttribute("aria-expanded","false");
        } else await expect(toggle).toBeHidden();
        await query.fill(name);
        await expect(cards.first().getByRole("heading")).toHaveText(name);
        await query.fill("no-matching-factory-".repeat(3));
        await expect(cards).toHaveCount(0);
        await directory.getByTestId("reset-factories").click();
        await expect(query).toBeFocused();
        await expect(cards).toHaveCount(total);

        if(phone) await toggle.press("Enter");
        const cityFilter = directory.getByTestId("factory-cities").getByRole("button", { name: city, exact: true });
        await cityFilter.click();
        if(phone) {
          await expect(toggle).toBeFocused();
          await expect(toggle).toContainText(city);
          await toggle.press("Enter");
        }
        await expect(cityFilter).toHaveAttribute("aria-pressed", "true");
        for (const shown of await cards.getByTestId("factory-city").allTextContents()) {
          expect(shown.trim()).toBe(city);
        }
        const capability = cards.first().getByTestId("factory-skill").first();
        const skill = await capability.innerText();
        const skillFilter = directory.getByTestId("factory-capabilities").getByRole("button", { name: skill, exact: true });
        await skillFilter.click();
        if(phone) {
          await expect(toggle).toBeFocused();
          await expect(toggle).toContainText(skill);
          await toggle.press("Enter");
        }
        await expect(skillFilter).toHaveAttribute("aria-pressed", "true");
        await expect(cityFilter).toHaveAttribute("aria-pressed", "true");
        await expect(cards.first()).toBeVisible();
        for (const card of await cards.all()) {
          await expect(card.getByTestId("factory-city")).toHaveText(city);
          await expect(card.getByText(skill, { exact: true })).toBeVisible();
        }
        await checkLayout(page, directory);
        await directory.getByTestId("reset-factories").click();
        await expect(cards).toHaveCount(total);
        await directory.getByTestId("sort-lead").click();
        const days = await cards.evaluateAll(items => items.map(item => Number(item.getAttribute("data-days"))));
        expect(days).toEqual([...days].sort((a, b) => a - b));

        const first = cards.first();
        const selected = await first.getByRole("heading").innerText();
        const open = first.getByTestId("factory-open");
        await open.press("Enter");
        const dialog = page.getByRole("dialog");
        await expect(dialog).toHaveAccessibleName(selected);
        await expect(dialog.getByTestId("factory-products")).toBeVisible();
        await expect(dialog.locator("a, form, input, textarea, iframe")).toHaveCount(0);
        await expect(dialog.getByRole("button")).toHaveCount(2);
        await checkLayout(page, dialog);
        await dialog.getByTestId("drawer-language").click();
        await expect(dialog).toHaveAttribute("lang", lang === "ar" ? "en" : "ar");
        await page.keyboard.press("Escape");
        await expect(open).toBeFocused();
        await expect(directory.getByTestId("sort-lead")).toHaveAttribute("aria-pressed", "true");
        await open.press("Enter");
        await dialog.getByTestId("drawer-close").click();
        await expect(open).toBeFocused();
        await expect(directory.locator("a, form, select")).toHaveCount(0);
        expect(errors).toEqual([]);
      });
    });
  }
}
