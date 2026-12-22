import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// The server's answers are played here. The real ones are checked in tests/sign-in-page.mjs.
for (const lang of ["ar", "en"]) {
  const ar = lang === "ar";
  test("sign-in page: button, refusal and what was typed " + lang, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: "souqak-lang", value: lang, url: baseURL! }]);
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/api/account/sign-in", route => route.fulfill({ status: 401, json: { error: "refused" } }));
    await page.goto("/sign-in?next=/search");
    await expect(page.locator("html")).toHaveAttribute("dir", ar ? "rtl" : "ltr");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

    const submit = page.locator('button[type="submit"]');
    const email = page.locator("#email"), password = page.locator("#password");
    await expect(submit).toBeDisabled();
    await email.fill("someone@example.test");
    await password.fill("not-the-password");
    await expect(submit).toBeEnabled();
    expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]);

    await password.press("Enter");
    await expect(page.locator("#sign-in-answer")).toContainText(ar ? "البريد الإلكتروني أو كلمة المرور غير صحيحة" : "Wrong email or password");
    await expect(password).toBeFocused();
    await expect(email).toHaveValue("someone@example.test");
    await expect(password).toHaveValue("not-the-password");
    expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]);

    await page.getByRole("button", { name: ar ? "إظهار كلمة المرور" : "Show password" }).click();
    await expect(password).toHaveAttribute("type", "text");
    await password.press("End");
    await password.pressSequentially("x");
    await expect(page.locator("#sign-in-answer")).toHaveCount(0);
    expect(page.url()).not.toContain("password");
    expect(errors).toEqual([]);
  });
}
