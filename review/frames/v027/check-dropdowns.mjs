import { chromium, expect } from "@playwright/test";

const origin = process.env.SOUQAK_REVIEW_ORIGIN ?? "http://127.0.0.1:3127";
const browser = await chromium.launch({ channel: "chrome" });

try {
  for (const lang of ["ar", "en"]) {
    for (const [width, height] of [[390, 844], [1366, 900], [1440, 1068]]) {
      const page = await browser.newPage({ viewport: { width, height } });
      await page.goto(new URL(lang, origin).href);

      for (const id of ["option-type", "category"]) {
        const trigger = page.locator("button#" + id);
        const fieldLabel = await page.locator("label[for=" + id + "]").innerText();
        const expectName = async () => {
          const visibleValue = await trigger.innerText();
          await expect(trigger).toHaveAccessibleName(fieldLabel + " " + visibleValue);
        };

        await expect(trigger).toBeEnabled();
        await expectName();
        const previousValue = await trigger.innerText();
        await trigger.press("Enter");
        await expect(page.getByRole("listbox")).toBeVisible();
        await trigger.press("Escape");
        await expect(page.getByRole("listbox")).toBeHidden();
        await expect(trigger).toBeFocused();

        await trigger.press("Enter");
        await trigger.press("End");
        await trigger.press("Enter");
        await expect(trigger).not.toHaveText(previousValue);
        await expectName();
      }

      await page.close();
      console.log(lang, width, height, "dropdown names and keyboard behavior passed");
    }
  }
} finally {
  await browser.close();
}
