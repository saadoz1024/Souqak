import { expect, type Page } from "@playwright/test";

// Select the displayed option through the same popup a shopper uses. Verify
// the backing form value too, since it is the value submitted on Apply.
export async function choose(page: Page, id: string, value: string) {
  const trigger = page.locator("button#" + id);
  const formField = page.locator("#" + id + " + select");
  await expect(trigger).toBeVisible();
  const label = await formField
    .locator('option[value="' + value + '"]')
    .innerText();
  await trigger.press("Enter");
  const list = page.locator("[role=listbox]:not(#brand-options)");
  await list.getByRole("option", { name: label, exact: true }).click();
  await expect(list).toHaveCount(0);
  await expect(formField).toHaveValue(value);
}
