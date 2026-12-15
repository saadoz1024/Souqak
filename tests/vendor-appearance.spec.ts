import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const api = "/api/vendor/appearance";
const localOrigin =
  process.env.SOUQAK_DASHBOARD_ORIGIN ?? "http://127.0.0.1:3142";
const enabled = process.env.SOUQAK_LOCAL_APPEARANCE === "1";
test.skip(
  !enabled,
  "The synthetic storefront editor requires explicit loopback opt-in.",
);

test("guards commands and keeps drafts, published revisions, stores and browsers separate", async ({
  request,
  playwright,
}) => {
  const other = await playwright.request.newContext({ baseURL: localOrigin });
  try {
    const post = (
      store: string,
      instance: string,
      data: unknown,
      origin = localOrigin,
    ) =>
      request.post(api + "/" + store, {
        data,
        headers: { origin, "X-Session-Instance": instance },
      });

    expect(
      (await post("living", "", { action: "publish", revision: 0 })).status(),
    ).toBe(403);
    const session = await request.post("/api/dashboard/session", {
      headers: { origin: localOrigin },
    });
    expect(session.status()).toBe(204);
    const instance = session.headers()["x-session-instance"];
    const secondSession = await other.post("/api/dashboard/session", {
      headers: { origin: localOrigin },
    });
    expect(secondSession.status()).toBe(204);
    const get = async (store: string, context = request) => {
      const response = await context.get(api + "/" + store);
      expect(response.status()).toBe(200);
      return response.json();
    };
    const initial = await get("living");
    const market = await get("market");
    const draft = {
      ...initial.draft,
      heading: { en: "A new collection", ar: "تشكيلة جديدة" },
      theme: "linen",
    };
    const save = { action: "save", revision: initial.revision, draft };
    expect(
      (await post("living", instance, save, "http://localhost:3218")).status(),
    ).toBe(403);
    expect(
      (
        await post(
          "living",
          secondSession.headers()["x-session-instance"],
          save,
        )
      ).status(),
    ).toBe(403);
    expect(
      (
        await post("living", instance, { ...save, owner: "someone-else" })
      ).status(),
    ).toBe(400);
    expect(
      (
        await post("living", instance, {
          ...save,
          draft: { ...draft, url: "javascript:0" },
        })
      ).status(),
    ).toBe(400);
    expect(
      (
        await post("living", instance, {
          ...save,
          draft: { ...draft, products: ["produce"] },
        })
      ).status(),
    ).toBe(400);
    expect(
      (
        await post("living", instance, {
          ...save,
          draft: { ...draft, products: ["draft-demo"] },
        })
      ).status(),
    ).toBe(400);
    const response = await post("living", instance, save);
    expect(response.status()).toBe(200);
    const saved = await response.json();
    expect(saved.draft).toEqual(draft);
    expect(saved.published).toEqual(initial.published);
    expect(
      (
        await post("living", instance, {
          action: "publish",
          revision: initial.revision,
        })
      ).status(),
    ).toBe(409);
    expect(
      (
        await post("market", instance, {
          action: "publish",
          revision: market.revision,
        })
      ).status(),
    ).toBe(403);
    const publish = await post("living", instance, {
      action: "publish",
      revision: saved.revision,
    });
    expect(publish.status()).toBe(200);
    const published = await publish.json();
    expect(published.published).toEqual(draft);
    expect(await get("market")).toEqual(market);
    expect(await get("living", other)).toEqual(initial);
    const restore = await post("living", instance, {
      action: "restore",
      revision: published.revision,
    });
    expect(restore.status()).toBe(200);
    expect((await restore.json()).published).toEqual(initial.published);
  } finally {
    await other.dispose();
  }
});

for (const lang of ["ar", "en"] as const) {
  test(`edits, previews, publishes and restores in ${lang}`, async ({
    page,
  }, testInfo) => {
    const ar = lang === "ar";
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const guest = await page.goto("/vendor/appearance?lang=" + lang);
    expect(guest?.status()).toBe(200);
    await expect(
      page.getByText(
        ar
          ? "افتح لوحة التاجر لبدء جلسة تجريبية."
          : "Open Vendor home to start a demo session.",
      ),
    ).toBeVisible();

    expect((await page.request.get("/store/living")).status()).toBe(404);
    await page.goto("/vendor/home");
    await expect(page.getByTestId("vendor-home")).toBeVisible();
    await page.getByRole("link", { name: "مظهر المتجر" }).click();
    if (!ar) await page.getByRole("link", { name: "English" }).click();
    await expect(page.locator("main")).toHaveAttribute(
      "dir",
      ar ? "rtl" : "ltr",
    );
    const text = ar ? "تشكيلة محلية" : "Local collection";
    const heading = page.getByLabel(ar ? "العنوان بالعربية" : "Arabic heading");
    const english = page.getByLabel(
      ar ? "العنوان بالإنجليزية" : "English heading",
    );
    const oldHeading = await (ar ? heading : english).inputValue();
    await heading.fill("تشكيلة محلية");
    await english.fill("Local collection");
    const theme = page.getByRole("combobox", { name: ar ? "القالب" : "Theme" });
    await theme.press("Enter");
    const themes = page.getByRole("listbox", { name: ar ? "القالب" : "Theme" });
    await expect(themes).toBeVisible();
    await theme.press("ArrowDown");
    await theme.press("Enter");
    await expect(theme).toBeFocused();
    await expect(theme).toContainText(ar ? "كتّان" : "Linen");
    await page
      .getByRole("button", {
        name: ar ? "تقديم المنتجات المختارة" : "Move Featured products up",
      })
      .press("Enter");
    await page
      .getByRole("checkbox", {
        name: ar ? "عرض نبذة عن المتجر" : "Show About the store",
      })
      .uncheck();
    await page.getByRole("button", { name: ar ? "الهاتف" : "Phone" }).click();
    const vacuum = ar
      ? "مكنسة روبوت ذكية لتنظيف الأرضيات"
      : "Smart robot vacuum";
    const search = page.getByRole("searchbox", {
      name: ar ? "ابحث في المنتجات" : "Search products",
    });
    await search.fill(vacuum);
    const products = page.getByRole("group", { name: ar ? "اختيار المنتجات" : "Product selection" });
    await expect(products.getByRole("checkbox")).toHaveCount(1);
    const selected = products.getByTestId("appearance-product-count");
    const countBefore = await selected.textContent();
    await page.getByRole("checkbox", { name: vacuum }).uncheck();
    await expect(selected).not.toHaveText(countBefore!);
    await search.clear();
    const preview = page.getByTestId("appearance-preview");
    await expect(preview.getByText(vacuum)).toHaveCount(0);
    await expect(preview).toHaveAttribute("data-mode", "phone");
    await expect(page.locator('[data-device="phone"]')).toContainText(text);
    await expect(preview.locator("article")).toHaveAttribute("data-theme", "linen");
    await expect(preview.getByRole("heading", { name: text })).toBeVisible();
    await expect(preview.locator("[data-section]").first()).toHaveAttribute(
      "data-section",
      "featured",
    );
    await expect(preview.locator('[data-section="about"]')).toHaveCount(0);
    await page
      .getByRole("button", { name: ar ? "الحاسوب" : "Desktop" })
      .click();
    await expect(preview).toHaveAttribute("data-mode", "desktop");
    await expect(page.locator('[data-device="laptop"]')).toContainText(text);
    if (testInfo.project.name === "phone") {
      const viewport = page.viewportSize()!;
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: viewport.height });
        const { boxes, viewportWidth } = await preview.evaluate((screen) => {
          const laptop = screen.closest('[data-device="laptop"]')!;
          const lid = laptop.firstElementChild!;
          const canvas = laptop.parentElement!;
          const boxes = [canvas, laptop, lid, screen].map((element) => {
            const { left, right, top, bottom } = element.getBoundingClientRect();
            return { left, right, top, bottom };
          });
          return { boxes, viewportWidth: window.innerWidth };
        });
        for (const [index, name] of ["laptop base", "laptop lid", "draft screen"].entries()) {
          const outer = boxes[index];
          const inner = boxes[index + 1];
          const label = `${lang} ${width}px ${name}`;
          expect(inner.left, label).toBeGreaterThanOrEqual(outer.left - 1);
          expect(inner.right, label).toBeLessThanOrEqual(outer.right + 1);
          expect(inner.top, label).toBeGreaterThanOrEqual(outer.top - 1);
          expect(inner.bottom, label).toBeLessThanOrEqual(outer.bottom + 1);
        }
        expect(viewportWidth).toBe(width);
        expect(boxes[3].left).toBeGreaterThanOrEqual(0);
        expect(boxes[3].right).toBeLessThanOrEqual(width);
      }
      await page.setViewportSize(viewport);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze()
      ).violations,
    ).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath("editor.png"),
      fullPage: true,
    });

    await page
      .getByRole("button", { name: ar ? "حفظ المسودة" : "Save draft" })
      .click();
    await expect(page.getByRole("status")).toContainText(
      ar ? "حُفظت المسودة" : "Draft saved",
    );
    await page.reload();
    await expect(ar ? heading : english).toHaveValue(text);
    const published = await page
      .getByRole("link", {
        name: ar ? "عرض المتجر المنشور" : "View published store",
      })
      .getAttribute("href");
    expect(published).toBeTruthy();
    const shop = await page.context().newPage();
    await shop.goto(published!);
    await expect(shop.getByRole("heading", { name: oldHeading })).toBeVisible();
    await page
      .getByRole("button", {
        name: ar ? "نشر المسودة المحفوظة" : "Publish saved draft",
      })
      .click();
    await expect(page.getByRole("status")).toContainText(
      ar ? "نُشرت المسودة" : "Draft published",
    );
    await shop.reload();
    await expect(shop.getByRole("heading", { name: text })).toBeVisible();
    await shop.screenshot({
      path: testInfo.outputPath("published.png"),
      fullPage: true,
    });
    await page
      .getByRole("button", {
        name: ar ? "استعادة النسخة السابقة" : "Restore previous version",
      })
      .click();
    await expect(page.getByRole("status")).toContainText(
      ar ? "استُعيدت النسخة السابقة" : "Previous version restored",
    );
    await shop.reload();
    await expect(shop.getByRole("heading", { name: oldHeading })).toBeVisible();
    const store = page.getByRole("combobox", {
      name: ar ? "المتجر" : "Store",
      exact: true,
    });
    await store.selectOption("market");
    await expect(
      page.getByRole("button", {
        name: ar ? "نشر المسودة المحفوظة" : "Publish saved draft",
      }),
    ).toBeDisabled();
    await expect(
      page
        .getByTestId("appearance-preview")
        .getByRole("heading", { name: ar ? "سوق واو" : "Wow Market" }),
    ).toBeVisible();
    expect(errors).toEqual([]);
  });
}
