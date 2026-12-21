import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";

const origin = "http://127.0.0.1:4372";
const entry = origin + "/customer/test";
const profile = origin + "/api/customer-test/profile";
const contextCookie = "souqak_customer_test_context";
const sessionCookie = "souqak_customer_test_session";

for (const language of ["en", "ar"]) {
  test(`WEB-059 profile, sign-out and recovery in ${language}`, async ({ page, browser }) => {
    const initial = randomBytes(20).toString("hex");
    const updated = randomBytes(20).toString("hex");
    const submit = (action: string) =>
      page.locator(`form[action="/api/customer-test/${action}"]`).getByRole("button").click();
    const readProfile = () => page.request.get(profile, { headers: { Referer: entry } });

    await page.goto(entry);
    if (language === "ar") await submit("language");
    await expect(page.locator("html")).toHaveAttribute("dir", language === "ar" ? "rtl" : "ltr");
    expect((await readProfile()).status()).toBe(401);
    await submit("choose-customer");
    const email = await page.locator('input[name="email"]').inputValue();
    await page.locator('input[name="password"]').fill(initial);
    await submit("register");
    await submit("open-inbox");
    await page.locator('input[name="code"]').fill(await page.getByTestId("customer-test-inbox-code").innerText());
    await submit("confirm");
    await submit("open-sign-in");
    await page.locator('input[name="password"]').fill(initial);
    await submit("sign-in");

    const account = page.getByTestId("customer-test-account");
    await expect(account.locator("dd")).toHaveText(email);
    const response = await readProfile();
    expect(response.headers()["cache-control"]).toBe("no-store");
    expect(await response.json()).toEqual({ email });
    await page.reload();
    await expect(account.locator("dd")).toHaveText(email);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await account.getByRole("button").first().evaluate((button) => button.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);

    const originalSession = (await page.context().cookies(entry)).find((cookie) => cookie.name === sessionCookie);
    if (!originalSession) throw new Error("Expected the fixture to issue a session cookie");
    const foreign = await browser.newContext();
    try {
      await foreign.request.get(entry);
      expect((await foreign.cookies(entry)).some((cookie) => cookie.name === contextCookie)).toBe(true);
      await foreign.addCookies([originalSession]);
      const refusal = await foreign.request.get(profile, { headers: { Referer: entry } });
      expect(refusal.status()).toBe(401);
      expect(await refusal.text()).not.toContain(email);
      const foreignPage = await foreign.newPage();
      await foreignPage.goto(entry);
      await expect(foreignPage.getByTestId("customer-test-account")).toHaveCount(0);
      await expect(foreignPage.locator("body")).not.toContainText(email);
    } finally {
      await foreign.close();
    }

    await submit("review-sign-out");
    await expect(page.getByTestId("customer-test-sign-out-review")).toBeVisible();
    await submit("cancel-sign-out");
    await expect(account.locator("dd")).toHaveText(email);
    await submit("review-sign-out");
    await submit("sign-out");
    const signIn = page.getByTestId("customer-test-sign-in");
    await expect(signIn).toBeVisible();
    await expect(page.locator("body")).not.toContainText(email);
    expect((await readProfile()).status()).toBe(401);
    await page.goBack();
    await expect(account).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText(email);
    await page.context().addCookies([originalSession]);
    expect((await readProfile()).status()).toBe(401);

    await submit("open-recovery");
    await submit("request-recovery");
    await submit("open-recovery-inbox");
    await page.locator('input[name="code"]').fill(await page.getByTestId("customer-test-recovery-code").innerText());
    await page.locator('input[name="password"]').fill(updated);
    await page.locator('input[name="confirmation"]').fill(updated);
    await submit("reset-password");
    await expect(page.getByTestId("customer-test-recovery-complete")).toBeVisible();
    await submit("recovery-sign-in");
    await page.locator('input[name="password"]').fill(updated);
    await submit("sign-in");
    await expect(account.locator("dd")).toHaveText(email);
    expect(await (await readProfile()).json()).toEqual({ email });
  });
}
