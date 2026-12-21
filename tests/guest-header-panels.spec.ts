import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

for (const lang of ["ar", "en"]) {
  const ar = lang === "ar";
  const names = {
    profile: ar ? "الملف الشخصي" : "Profile",
    alerts: ar ? "التنبيهات" : "Notifications",
    close: ar ? "إغلاق" : "Close",
    cart: ar ? "سلة التسوق" : "Shopping cart",
  };
  const guest = ar ? "أنت تتصفح كزائر." : "You’re browsing as a guest.";
  const noAlerts = ar
    ? "تنبيهات الحساب غير متاحة للزوار."
    : "Account notifications are unavailable for guests.";

  test(`WEB-011 keyboard, focus and guest content ${lang}`, async ({
    page,
  }) => {
    await page.goto("/");
    if (!ar) await page.getByTestId("language").click();
    await expect(page.locator("html")).toHaveAttribute(
      "dir",
      ar ? "rtl" : "ltr",
    );
    const profile = page.getByRole("button", {
      name: names.profile,
      exact: true,
    });
    const alerts = page.getByRole("button", {
      name: names.alerts,
      exact: true,
    });
    const profilePanel = page.getByRole("region", { name: names.profile });
    const alertsPanel = page.getByRole("region", { name: names.alerts });
    const closeProfile = profilePanel.getByRole("button", {
      name: names.close,
    });

    await profile.press("Enter");
    await expect(closeProfile).toBeFocused();
    await expect(profilePanel.locator("p")).toHaveText(guest);
    await expect(profilePanel.getByRole("link")).toHaveCount(0);
    await expect(profilePanel.getByRole("button")).toHaveCount(1);
    await expect(alertsPanel).toHaveCount(0);
    const { violations } = await new AxeBuilder({ page })
      .include('[data-testid="guest-profile-panel"]')
      .analyze();
    expect(violations.map(({ id }) => id)).toEqual([]);

    await page.keyboard.press("Escape");
    await expect(profile).toBeFocused();
    await expect(profilePanel).toHaveCount(0);

    await profile.press("Space");
    await expect(closeProfile).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(alerts).toBeFocused();
    await expect(profilePanel).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect(alertsPanel.locator("p")).toHaveText(noAlerts);
    await expect(alertsPanel.getByRole("list")).toHaveCount(0);
    await expect(alertsPanel.getByRole("link")).toHaveCount(0);
    const closeAlerts = alertsPanel.getByRole("button", { name: names.close });
    await expect(closeAlerts).toBeFocused();
    await closeAlerts.press("Enter");
    await expect(alerts).toBeFocused();
    await expect(alertsPanel).toHaveCount(0);
  });

  test(`WEB-011 independent panels and device basket ${lang}`, async ({
    page,
  }, info) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        "souqak.demo.v1",
        JSON.stringify({
          items: { iphone: 1 },
          saved: ["watch"],
        }),
      );
    });
    await page.goto("/");
    if (!ar) await page.getByTestId("language").click();
    const profile = page.getByRole("button", {
      name: names.profile,
      exact: true,
    });
    const alerts = page.getByRole("button", {
      name: names.alerts,
      exact: true,
    });
    const profilePanel = page.getByRole("region", { name: names.profile });
    const alertsPanel = page.getByRole("region", { name: names.alerts });
    const basket = page.getByTestId("cart");

    await expect(basket).toHaveAttribute("data-count", "1");
    await profile.click();
    await expect(profilePanel).toBeInViewport({ ratio: 1 });
    await alerts.click();
    await expect(profilePanel).toHaveCount(0);
    await expect(alertsPanel).toBeInViewport({ ratio: 1 });
    await expect(alertsPanel.getByTestId("cart-item")).toHaveCount(0);
    await expect(alertsPanel.locator("p")).toHaveText(noAlerts);
    await page.locator(".stripe").click({ position: { x: 1, y: 1 } });
    await expect(alertsPanel).toHaveCount(0);

    await profile.click();
    await basket.click();
    const cartPanel = page.getByRole("dialog", { name: names.cart });
    await expect(profilePanel).toHaveCount(0);
    await expect(alertsPanel).toHaveCount(0);
    await expect(cartPanel.getByTestId("cart-item")).toHaveCount(1);
    await expect(cartPanel.locator('a[href="?product=watch"]')).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(basket).toBeFocused();

    await alerts.click();
    const viewport = page.viewportSize()!;
    for (const target of [
      profile,
      alerts,
      basket,
      alertsPanel.getByRole("button"),
    ]) {
      const box = (await target.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    }
    const popup = (await alertsPanel.boundingBox())!;
    const trigger = (await alerts.boundingBox())!;
    expect(popup.y).toBeGreaterThanOrEqual(trigger.y + trigger.height);
    await expect(alertsPanel).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath("guest-header-alerts.png") });
  });
}
