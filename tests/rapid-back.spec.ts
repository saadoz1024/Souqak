import { expect, test } from "@playwright/test";

test("immediate Back returns to the Apple rating filter even when the products do not change", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(
    "/?category=electronics&min=99.00&max=729.00&rating=4.5&sort=rating",
  );
  const search = page.getByTestId("search");
  await search.fill("Apple");
  await search.press("Enter");
  await expect(page).toHaveURL(/q=Apple/);
  await expect(page.locator("#main")).toBeFocused();

  const original = new URL(page.url());
  expect(original.searchParams.get("rating")).toBe("4.5");
  const removed = new URL(original);
  removed.searchParams.delete("rating");
  const chip = page.locator("#remove-rating");
  // The two view buttons between the sort list and the applied filters come with the results.
  await expect(page.getByTestId("product-link")).toHaveCount(2);
  await page.locator("button#sort-products").focus();
  for (const view of ["عرض شبكي", "عرض قائمة"]) {
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: view, exact: true })).toBeFocused();
  }
  await page.keyboard.press("Tab");
  await expect(page.locator("#remove-category")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(chip).toBeFocused();
  await expect(page.getByTestId("product-link")).toHaveCount(2);
  await chip.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const top = await page.evaluate(() => scrollY);

  // Both URLs have the same two products. Go Back as soon as history changes.
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(removed.href);
    await page.goBack();
    await expect(page).toHaveURL(original.href);
    await expect(chip).toBeFocused();
    await expect(page.getByTestId("product-link")).toHaveCount(2);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(top, 0);
  }
  // A completed return must not affect the next navigation.
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(removed.href);
  await expect(chip).toHaveCount(0);
  await expect(page.locator("#main")).toBeFocused();
  await expect(page.getByTestId("product-link")).toHaveCount(2);
});
