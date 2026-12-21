import { expect, test, type Page } from "@playwright/test";

test.skip(
  process.env.SOUQAK_LOCAL_SIGN_IN_DEMO !== "1" ||
    process.env.SOUQAK_LOCAL_RECOVERY_DEMO !== "1" ||
    process.env.SOUQAK_LOCAL_REGISTRATION_DEMO !== "1",
  "Requires the three local shopper demo opt-ins.",
);

function watchLocalActions(page: Page) {
  const errors: string[] = [];
  const writes: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (!["GET", "HEAD"].includes(request.method()))
      writes.push(request.method());
  });
  return async () => {
    expect(errors).toEqual([]);
    expect(writes).toEqual([]);
    expect(await page.context().cookies()).toEqual([]);
    expect(
      await page.evaluate(() => [localStorage.length, sessionStorage.length]),
    ).toEqual([0, 0]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth));
  };
}

test("registration validates the customer path and retains inputs on Back", async ({
  page,
}, testInfo) => {
  const checkLocalActions = watchLocalActions(page);
  expect((await page.goto("/demo/registration"))?.status()).toBe(200);
  await expect(page.getByRole("main")).toHaveAttribute("dir", "rtl");
  await page.screenshot({ path: testInfo.outputPath("W016-ar.png") });
  await page.getByRole("button", { name: "English" }).click();
  const email = page.getByLabel("Email address");
  const next = page.getByRole("button", { name: "Continue", exact: true });
  await email.fill("invalid");
  await next.click();
  expect(
    await email.evaluate(
      (input: HTMLInputElement) => input.validity.typeMismatch,
    ),
  ).toBe(true);
  await email.fill("shopper@example.invalid");
  await email.press("Enter");
  await expect(
    page.getByRole("button", { name: "Continue as a seller" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Continue as an investor" }),
  ).toBeDisabled();
  await page.screenshot({ path: testInfo.outputPath("W017-en.png") });
  await page.getByRole("button", { name: "Continue as a customer" }).click();

  const confirm = page.getByRole("button", { name: "Confirm", exact: true });
  const back = page.getByRole("button", { name: "Back", exact: true });
  await confirm.click();
  await expect(
    page.getByRole("heading", { name: "Create your account" }),
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("W018-en.png") });
  await page.getByLabel("Full name").fill("Sample Shopper");
  await page.getByLabel("Phone number").fill("000000000");
  await page.getByLabel("Country or region").selectOption("id");
  await page.getByLabel("Year", { exact: true }).selectOption("2000");
  await page.getByLabel("Month", { exact: true }).selectOption("2");
  const day = page.getByLabel("Day", { exact: true });
  await day.selectOption("29");
  await page.getByLabel("Year", { exact: true }).selectOption("2001");
  await expect(day).toHaveValue("");
  await day.selectOption("28");
  await page.getByLabel("Sample password").fill("demo-example");
  await confirm.click();
  await expect(
    page.getByRole("heading", { name: "Set your delivery destination" }),
  ).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath("W019-en.png") });
  await back.click();
  await expect(page.getByLabel("Full name")).toHaveValue("Sample Shopper");
  await confirm.click();
  await page.getByLabel("City").selectOption("jakarta");
  await page.getByLabel("Postal code").fill("00000");
  await confirm.click();
  await expect(page.getByLabel("Full address")).toBeFocused();
  await page.getByLabel("Full address").fill("Sample address");
  await confirm.click();
  await confirm.click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "Choose three interests or skip this step.",
  );
  for (const name of [
    "Electronics",
    "Fashion and accessories",
    "Home and living",
  ]) {
    await page.getByRole("checkbox", { name }).check();
  }
  await confirm.click();
  await expect(page.getByRole("status")).toHaveText(
    "Demo validation complete. No account was created.",
  );
  await page.screenshot({ path: testInfo.outputPath("W020-en.png") });
  await back.click();
  await expect(page.getByLabel("Full address")).toHaveValue("Sample address");
  await confirm.click();
  await page.getByRole("checkbox", { name: "Electronics" }).uncheck();
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Demo validation complete. No account was created.",
  );
  await confirm.click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "Choose three interests or skip this step.",
  );
  await checkLocalActions();
  await page.reload();
  await page.getByRole("button", { name: "English" }).click();
  await expect(email).toHaveValue("");
});

test("sign-in and recovery simulate failures, correction and a local return", async ({
  page,
}, testInfo) => {
  const checkLocalActions = watchLocalActions(page);
  expect((await page.goto("/demo/sign-in"))?.status()).toBe(200);
  await expect(page.getByRole("main")).toHaveAttribute("dir", "rtl");
  await page.screenshot({ path: testInfo.outputPath("W011-ar.png") });
  await page.getByRole("button", { name: "English" }).click();
  await expect(
    page.getByRole("button", { name: "Sign in with Google" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Sign in with Apple" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("checkbox", { name: "Remember me" }),
  ).toBeDisabled();
  await page
    .getByRole("textbox", { name: "Email address" })
    .fill("shopper@example.invalid");
  const password = page.getByLabel("Password", { exact: true });
  await password.fill("demo-example");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await password.press("Enter");
  const error = page.getByRole("main").getByRole("alert");
  await expect(error).toContainText("Incorrect password in this demo.");
  await expect(password).toHaveAttribute("type", "password");
  await expect(password).toHaveValue("demo-example");
  await page.screenshot({ path: testInfo.outputPath("W012-en.png") });
  await password.fill("demo-example-2");
  await expect(error).toBeEmpty();

  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(
    page.getByRole("heading", { name: "Enter the OTP code" }),
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("W013-en.png") });
  await page.getByRole("button", { name: "Resend code" }).click();
  await expect(page.getByRole("status")).toContainText("No message was sent.");
  const next = page.getByRole("button", { name: "Continue", exact: true });
  await next.click();
  await expect(page.getByRole("status")).toHaveText(
    "Enter the sample code shown above.",
  );
  for (const [index, digit] of [..."١٢٣٤٥"].entries()) {
    await page
      .getByLabel(`Code digit ${index + 1}`, { exact: true })
      .fill(digit);
  }
  await next.click();
  await expect(
    page.getByRole("heading", { name: "Create a new password" }),
  ).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath("W014-en.png") });
  const confirm = page.getByRole("button", { name: "Confirm", exact: true });
  await confirm.click();
  await expect(page.getByRole("status")).toHaveText(
    "Choose a sample in both fields.",
  );
  await page.getByLabel("Password", { exact: true }).selectOption("0");
  const repeat = page.getByLabel("Re-enter password", { exact: true });
  await repeat.selectOption("1");
  await confirm.click();
  await expect(page.getByRole("status")).toHaveText(
    "Choose the same sample in both fields.",
  );
  await repeat.selectOption("0");
  await confirm.click();
  await expect(
    page.getByRole("heading", { name: "Recovery demo complete" }),
  ).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath("W015-en.png") });
  await page.getByRole("link", { name: "Sign in again" }).click();
  await expect(
    page.getByRole("heading", { name: "Welcome back!" }),
  ).toBeVisible();
  await expect(password).toHaveValue("");
  await checkLocalActions();
});

test("the local guard rejects mismatched origins and forwarded requests on every route", async ({
  request,
}) => {
  for (const path of [
    "/demo/registration",
    "/demo/sign-in",
    "/demo/recovery",
  ]) {
    expect((await request.get(path)).status()).toBe(200);
    expect(
      (
        await request.get(path, {
          headers: { origin: "https://example.invalid" },
        })
      ).status(),
    ).toBe(404);
    expect(
      (
        await request.get(path, { headers: { forwarded: "for=192.0.2.1" } })
      ).status(),
    ).toBe(404);
  }
});
