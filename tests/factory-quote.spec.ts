import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import type { Page, Route } from "@playwright/test";

const path = "**/api/dashboard";
const requestRead = { action: "factory.request.read", id: "r1" };
const attachmentRead = { action: "factory.attachment.read", id: "f1", parentId: "r1" };
const note = "Synthetic FAC-013 notes";
const lifecycleNote = "Synthetic FAC-013 lifecycle";

test.use({ launchOptions: { ignoreDefaultArgs: ["--disable-back-forward-cache"] } });

async function fillDraft(page: Page, notes = lifecycleNote) {
  const dialog = page.getByRole("dialog");
  await dialog.getByTestId("factory-quote-start").click();
  await dialog.getByLabel("Total quote amount (SAR)").fill("19.87");
  await dialog.getByLabel("Quantity in units").fill("427");
  await dialog.getByLabel("Notes (optional)").fill(notes);
}

function holdRead() {
  let receive!: (route: Route) => void;
  const received = new Promise<Route>(resolve => { receive = resolve; });
  let release!: () => void;
  const finished = new Promise<void>(resolve => { release = resolve; });
  async function finish(action: (route: Route) => Promise<void>) {
    try {
      await action(await received);
    } finally {
      release();
    }
  }
  return {
    received,
    finish,
    hold(route: Route) {
      receive(route);
      return finished;
    },
    async respond(allowed: boolean, denial = 404, result: object = { id: "r1", status: "open" }) {
      await finish(route => route.fulfill(allowed
          ? { json: result }
          : { status: denial, json: {} }));
    },
  };
}

test("Factory conceals the first protected read when the session instance changes mid-mount", async ({ page }) => {
  let protectedReadCompleted = false;
  let anchoredBeforeProtectedRead = false;
  await page.route(path, async route => {
    const response = await route.fetch();
    if (route.request().postDataJSON().action === attachmentRead.action) protectedReadCompleted = true;
    await route.fulfill({ response });
  });
  await page.route("**/api/dashboard/session", async route => {
    const response = await route.fetch();
    if (!protectedReadCompleted && route.request().method() === "GET" && response.status() === 204)
      anchoredBeforeProtectedRead = true;
    await route.fulfill({
      response,
      headers: protectedReadCompleted && route.request().method() === "GET"
        ? { ...response.headers(), "x-session-instance": "c".repeat(32) }
        : response.headers(),
    });
  });
  await page.goto("/factory");
  const dialog = page.getByRole("dialog");
  await dialog.getByTestId("drawer-language").click();
  await expect(dialog.getByText("Request unavailable")).toBeVisible();
  expect(anchoredBeforeProtectedRead).toBe(true);
  expect(protectedReadCompleted).toBe(true);
  await expectProtectedContextHidden(page);
});

async function expectProtectedContextHidden(page: Page) {
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator("input, textarea")).toHaveCount(0);
  await expect(dialog.getByTestId("factory-quote-start")).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText(/\br1\b|\bf1\b|Synthetic FAC-013 lifecycle/);
  await expect(page.locator("dialog")).not.toContainText(/\br1\b|\bf1\b|Synthetic FAC-013 lifecycle/);
}

test("Factory hides a populated draft during check again and restores it on same-request success", async ({ page }) => {
  const pending = holdRead();
  let next = false;
  await page.route(path, route => {
    if (!next || route.request().postDataJSON().action !== requestRead.action) return route.continue();
    next = false;
    return pending.hold(route);
  });
  await page.goto("/factory");
  const dialog = page.getByRole("dialog");
  await dialog.getByTestId("drawer-language").click();
  await fillDraft(page);
  next = true;
  const check = dialog.getByRole("button", { name: "Check again" });
  await check.click();
  await pending.received;
  try {
    await expectProtectedContextHidden(page);
  } finally {
    await pending.respond(true);
  }
  await expect(dialog.getByLabel("Total quote amount (SAR)")).toHaveValue("19.87");
  await expect(dialog.getByLabel("Quantity in units")).toHaveValue("427");
  await expect(dialog.getByLabel("Notes (optional)")).toHaveValue(lifecycleNote);
  await expect(check).toBeFocused();
});

test("Factory hides a reviewed quote after session return until a fresh parent decision", async ({ page }) => {
  const pending = holdRead();
  let next = false;
  await page.route(path, route => {
    if (!next || route.request().postDataJSON().action !== requestRead.action) return route.continue();
    next = false;
    return pending.hold(route);
  });
  await page.goto("/factory");
  const dialog = page.getByRole("dialog");
  await dialog.getByTestId("drawer-language").click();
  await fillDraft(page);
  const review = dialog.getByRole("heading", { name: "Unsent quote draft" });
  await dialog.getByRole("button", { name: "Review draft" }).click();
  await expect(review).toBeFocused();
  next = true;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await pending.received;
  try {
    await expect(page.getByText("Checking session…", { exact: true })).toHaveCount(0);
    await expectProtectedContextHidden(page);
    await expect(review).toHaveCount(0);
  } finally {
    await pending.respond(false);
  }
  await expect(dialog.getByRole("button", { name: "Back" })).toBeFocused();
  await expectProtectedContextHidden(page);
});

test("Factory discards a draft on pagehide and suppresses its old request context during restore", async ({ page }) => {
  const pending = holdRead();
  let next = false;
  await page.route(path, route => {
    if (!next || route.request().postDataJSON().action !== requestRead.action) return route.continue();
    next = false;
    return pending.hold(route);
  });
  await page.goto("/factory");
  const dialog = page.getByRole("dialog");
  await dialog.getByTestId("drawer-language").click();
  await fillDraft(page);
  next = true;
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  await pending.received;
  try {
    await expectProtectedContextHidden(page);
  } finally {
    await pending.respond(true);
  }
  await dialog.getByTestId("factory-quote-start").click();
  await expect(dialog.getByLabel("Notes (optional)")).toHaveValue("");
});

test("Factory waits for page restoration when a pending session return completes after pagehide", async ({ page }) => {
  let parked = false;
  let protectedReadsWhileParked = 0;
  let freshChecksWhileParked = 0;
  let next = false;
  let requestSeen!: () => void;
  const received = new Promise<void>(resolve => { requestSeen = resolve; });
  let release!: () => void;
  const resumeResponse = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/dashboard/session", async route => {
    if (parked) freshChecksWhileParked++;
    if (!next || route.request().method() !== "GET") return route.continue();
    next = false;
    const response = await route.fetch();
    requestSeen();
    await resumeResponse;
    await route.fulfill({ response });
  });
  page.on("request", request => {
    if (parked && request.url().endsWith("/api/dashboard")) protectedReadsWhileParked++;
  });
  await page.goto("/factory");
  const dialog = page.getByRole("dialog");
  await dialog.getByTestId("drawer-language").click();
  await fillDraft(page);
  await page.evaluate(() => {
    window.addEventListener("souqak-session-returned", () => {
      document.documentElement.dataset.factoryObservedReturn = "yes";
    }, { once: true });
  });
  next = true;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await received;
  parked = true;
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  release();
  await expect(page.locator("html")).toHaveAttribute("data-factory-observed-return", "yes");
  await expect(page.getByText("Checking session…", { exact: true })).toHaveCount(0);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expectProtectedContextHidden(page);
  expect(protectedReadsWhileParked).toBe(0);
  expect(freshChecksWhileParked).toBe(0);
  parked = false;
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await dialog.getByTestId("factory-quote-start").click();
  await expect(dialog.getByLabel("Notes (optional)")).toHaveValue("");
});

for (const allowBootstrap of [true, false]) {
  test("Factory settles after restoration during first bootstrap " + (allowBootstrap ? "success" : "denial"), async ({ page }) => {
    const pending = holdRead();
    let bootstrapCount = 0;
    const protectedReads: unknown[] = [];
    await page.route("**/api/dashboard/session", route => {
      if (route.request().method() !== "POST") return route.continue();
      bootstrapCount++;
      return pending.hold(route);
    });
    page.on("request", request => {
      if (request.url().endsWith("/api/dashboard")) protectedReads.push(request.postDataJSON());
    });
    await page.goto("/factory");
    await pending.received;
    try {
      await page.evaluate(() => {
        window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
        window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
      });
      await expectProtectedContextHidden(page);
      expect(bootstrapCount).toBe(1);
      expect(protectedReads).toEqual([]);
    } finally {
      if (allowBootstrap) await pending.finish(route => route.continue());
      else await pending.respond(false, 403);
    }
    const dialog = page.getByRole("dialog");
    if (allowBootstrap) {
      await expect(dialog.getByTestId("factory-quote-start")).toBeVisible();
      expect(protectedReads).toEqual([requestRead, requestRead, attachmentRead]);
    } else {
      await expect(dialog.getByTestId("restart-session")).toBeVisible();
      await expectProtectedContextHidden(page);
      expect(protectedReads).toEqual([]);
    }
    expect(bootstrapCount).toBe(1);
  });
}

test("Factory starts a blank draft across browser Back and Forward", async ({ page }, info) => {
  const protocol = await page.context().newCDPSession(page);
  await protocol.send("Page.enable");
  const cacheMisses: unknown[] = [];
  protocol.on("Page.backForwardCacheNotUsed", event => cacheMisses.push(event.notRestoredExplanations));
  await page.addInitScript(() => window.addEventListener("pageshow", event => {
    document.documentElement.dataset.restoredFromHistory = String(event.persisted);
  }));
  await page.goto("/factory");
  const dialog = page.getByRole("dialog");
  await dialog.getByTestId("drawer-language").click();
  await fillDraft(page);
  await page.goto("/factory/home");
  await page.goBack({ waitUntil: "commit" });
  await expect(dialog.getByTestId("factory-quote-start")).toBeVisible();
  const cameFromCache = await page.locator("html").getAttribute("data-restored-from-history");
  await info.attach("browser-history", { body: `pageshow.persisted=${cameFromCache}`, contentType: "text/plain" });
  if (cameFromCache !== "true")
    await info.attach("browser-history-cache-miss", { body: JSON.stringify(cacheMisses), contentType: "application/json" });
  await dialog.getByTestId("factory-quote-start").click();
  await expect(dialog.locator("textarea")).toHaveValue("");
  await page.goForward({ waitUntil: "commit" });
  await expect(page).toHaveURL(/\/factory\/home$/);
  await expect(page.getByTestId("factory-quote-start")).toHaveCount(0);
});

for (const denial of [404, 403]) {
  test(`Factory ignores an old ${denial} after a newer authorized reopen`, async ({ page }) => {
    const pending = holdRead();
    let next = false;
    await page.route(path, route => {
      if (!next || route.request().postDataJSON().action !== requestRead.action) return route.continue();
      next = false;
      return pending.hold(route);
    });
    await page.goto("/factory");
    const dialog = page.getByRole("dialog");
    await dialog.getByTestId("drawer-language").click();
    await fillDraft(page);
    next = true;
    await dialog.getByRole("button", { name: "Review draft" }).click();
    const old = (await pending.received).request();
    const completed = Promise.race([
      page.waitForResponse(response => response.request() === old)
        .then(response => ({ status: response.status() })),
      page.waitForEvent("requestfailed", { predicate: request => request === old })
        .then(request => ({ failure: request.failure()?.errorText })),
    ]);
    try {
      await dialog.getByTestId("drawer-close").click();
      await page.getByTestId("open-record").press("Enter");
      await fillDraft(page, "Synthetic new draft");
    } finally {
      const [outcome, reply] = await Promise.all([
        completed, pending.respond(false, denial).catch((error: unknown) => error),
      ]);
      await test.info().attach("obsolete-factory-read", {
        body: JSON.stringify({ attemptedStatus: denial, ...outcome }),
        contentType: "application/json",
      });
      if ("status" in outcome) {
        if (reply) throw reply;
        expect(outcome.status).toBe(denial);
      } else {
        expect(outcome.failure).toMatch(/abort/i);
      }
    }
    await dialog.getByRole("button", { name: "Review draft" }).click();
    await expect(dialog.getByText("Synthetic new draft", { exact: true })).toBeVisible();
    await expect(dialog).not.toContainText(lifecycleNote);
    await expect(dialog.getByTestId("restart-session")).toHaveCount(0);
  });
}

for (const responseCase of [
  { action: requestRead.action, status: 200, newerDenial: requestRead.action },
  { action: attachmentRead.action, status: 200, newerDenial: attachmentRead.action },
  { action: attachmentRead.action, status: 403, newerDenial: null },
]) {
  test(`Factory ignores delivered stale ${responseCase.action} ${responseCase.status} when transport ignores abort`, async ({ page }) => {
    const pending = holdRead();
    let holdNext = false;
    let oldHeld = false;
    await page.addInitScript(() => {
      const fetchWithSignal = window.fetch.bind(window);
      window.fetch = (input, init) => {
        if (input === "/api/dashboard" && typeof init?.body === "string") {
          const command = JSON.parse(init.body);
          if (document.documentElement.dataset.factoryIgnoreAbort === command.action) {
            delete document.documentElement.dataset.factoryIgnoreAbort;
            return fetchWithSignal(input, { ...init, signal: undefined });
          }
        }
        return fetchWithSignal(input, init);
      };
    });
    await page.route(path, route => {
      const { action } = route.request().postDataJSON();
      if (holdNext && action === responseCase.action) {
        holdNext = false;
        oldHeld = true;
        return pending.hold(route);
      }
      if (oldHeld && action === responseCase.newerDenial)
        return route.fulfill({ status: 404, json: {} });
      return route.continue();
    });
    await page.goto("/factory");
    const dialog = page.getByRole("dialog");
    await dialog.getByTestId("drawer-language").click();
    await fillDraft(page);
    await page.evaluate(action => { document.documentElement.dataset.factoryIgnoreAbort = action; }, responseCase.action);
    holdNext = true;
    await dialog.getByRole("button", { name: "Check again" }).click();
    const old = (await pending.received).request();
    const delivered = page.waitForResponse(response => response.request() === old);
    try {
      await expectProtectedContextHidden(page);
      await dialog.getByTestId("drawer-close").click();
      await page.getByTestId("open-record").press("Enter");
      if (responseCase.newerDenial === requestRead.action) {
        await expect(dialog.getByRole("button", { name: "Back" })).toBeVisible();
      } else {
        await fillDraft(page, "Synthetic newly authorized draft");
      }
    } finally {
      const result = responseCase.action === requestRead.action ? { id: "r1", status: "open" } : { id: "f1" };
      await pending.respond(responseCase.status === 200, responseCase.status, result);
    }
    expect((await delivered).status()).toBe(responseCase.status);
    if (responseCase.newerDenial === requestRead.action) {
      await expectProtectedContextHidden(page);
      await expect(dialog.getByRole("button", { name: "Back" })).toBeVisible();
    } else {
      await dialog.getByRole("button", { name: "Review draft" }).click();
      await expect(dialog.getByText("Synthetic newly authorized draft", { exact: true })).toBeVisible();
      if (responseCase.newerDenial === attachmentRead.action) {
        await expect(dialog.getByText("f1", { exact: true })).toHaveCount(0);
      } else {
        await expect(dialog.getByText("Access permitted", { exact: true })).toBeVisible();
      }
    }
    await expect(dialog.getByTestId("restart-session")).toHaveCount(0);
  });
}

test("Factory keeps the review and its values through a recoverable Retry", async ({ page }) => {
  let fail = false;
  await page.route(path, route => {
    if (!fail || route.request().postDataJSON().action !== requestRead.action) return route.continue();
    fail = false;
    return route.fulfill({ status: 503, json: {} });
  });
  await page.goto("/factory");
  const dialog = page.getByRole("dialog");
  await dialog.getByTestId("drawer-language").click();
  await fillDraft(page);
  const review = dialog.getByRole("heading", { name: "Unsent quote draft" });
  await dialog.getByRole("button", { name: "Review draft" }).click();
  await expect(review).toBeFocused();
  fail = true;
  await dialog.getByRole("button", { name: "Check again" }).click();
  const retry = dialog.getByRole("button", { name: "Retry" });
  await expect(retry).toBeFocused();
  await expectProtectedContextHidden(page);
  await expect(review).toHaveCount(0);
  await retry.press("Enter");
  await expect(review).toBeVisible();
  await expect(dialog.getByText("19.87", { exact: true })).toBeVisible();
  await expect(dialog.getByText("427", { exact: true })).toBeVisible();
  await expect(dialog.getByText(lifecycleNote, { exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Check again" })).toBeFocused();
});

test("Factory clears the draft after returning to a tab whose session was lost", async ({ page, context }) => {
  await page.goto("/factory");
  const dialog = page.getByRole("dialog");
  await dialog.getByTestId("drawer-language").click();
  await fillDraft(page);
  const protocol = await context.newCDPSession(page);
  await protocol.send("Emulation.setFocusEmulationEnabled", { enabled: false });
  const second = await context.newPage();
  try {
    const secondaryProtocol = await context.newCDPSession(second);
    await secondaryProtocol.send("Emulation.setFocusEmulationEnabled", { enabled: false });
    await second.bringToFront();
    await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(false);
    await context.clearCookies({ name: /^souqak-dashboard-preview-/ });
    await page.bringToFront();
    await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true);
    await expect(dialog.getByTestId("restart-session")).toBeVisible();
    await expectProtectedContextHidden(page);
    await dialog.getByTestId("restart-session").click();
    await dialog.getByTestId("factory-quote-start").click();
    await expect(dialog.getByLabel("Notes (optional)")).toHaveValue("");
  } finally {
    await second.close();
  }
});

test("Factory discards the draft if the request stays readable in a different session", async ({ page }) => {
  let replace = false;
  await page.route("**/api/dashboard/session", async route => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: replace && route.request().method() === "GET"
        ? { ...response.headers(), "x-session-instance": "b".repeat(32) }
        : response.headers(),
    });
  });
  await page.goto("/factory");
  const dialog = page.getByRole("dialog");
  await dialog.getByTestId("drawer-language").click();
  await fillDraft(page);
  replace = true;
  await dialog.getByRole("button", { name: "Check again" }).click();
  await expect(dialog.getByText("Request unavailable", { exact: true })).toBeVisible();
  await expectProtectedContextHidden(page);
});

for (const lang of ["ar", "en"] as const) {
  test(`Factory reviews an unsent draft and discards it on cancel · ${lang}`, async ({ page }, info) => {
    const requests: { path: string; body: string | null }[] = [];
    const urls: string[] = [];
    const errors: string[] = [];
    page.on("request", request => {
      urls.push(request.url());
      if (request.method() !== "GET") requests.push({
        path: new URL(request.url()).pathname,
        body: request.postData(),
      });
    });
    page.on("pageerror", error => errors.push(error.message));
    await page.goto("/factory");
    const dialog = page.getByRole("dialog");
    if (lang === "en") await dialog.getByTestId("drawer-language").click();
    const ar = lang === "ar";
    await expect(dialog).toHaveAttribute("dir", ar ? "rtl" : "ltr");
    const open = dialog.getByTestId("factory-quote-start");
    const amount = dialog.getByLabel(ar ? "إجمالي العرض (ر.س)" : "Total quote amount (SAR)", { exact: true });
    const quantity = dialog.getByLabel(ar ? "الكمية بالقطع" : "Quantity in units", { exact: true });
    const notes = dialog.getByLabel(ar ? "ملاحظات (اختياري)" : "Notes (optional)", { exact: true });
    const review = dialog.getByRole("button", { name: ar ? "مراجعة المسودة" : "Review draft" });
    const heading = dialog.getByRole("heading", { name: ar ? "مسودة عرض سعر غير مرسلة" : "Unsent quote draft" });
    const cancel = dialog.getByRole("button", { name: ar ? "إلغاء المسودة" : "Cancel draft" });
    const touch = info.project.name === "phone";
    if (touch) await open.tap();
    else await open.press("Enter");
    await expect(amount).toBeFocused();
    await expect(amount).toHaveCSS("direction", "ltr");
    await amount.fill("1.001");
    await quantity.fill("0");
    await notes.fill(note);
    if (touch) await review.tap();
    else await review.press("Enter");
    await expect(amount).toBeFocused();
    await expect(amount).toHaveAttribute("aria-invalid", "true");
    await expect(quantity).toHaveAttribute("aria-invalid", "true");
    await expect(notes).toHaveValue(note);
    await amount.fill(ar ? "١٢٫٣٤" : "12.34");
    await quantity.fill(ar ? "٥" : "5");
    if (touch) await review.tap();
    else await notes.press("Tab");
    if (!touch) {
      await expect(review).toBeFocused();
      await page.keyboard.press("Enter");
    }
    await expect(heading).toBeFocused();
    await expect(dialog.getByText(ar ? "١٢٫٣٤" : "12.34", { exact: true })).toBeVisible();
    await expect(dialog.getByText(note, { exact: true })).toBeVisible();
    await expect(dialog.getByText("r1", { exact: true })).toBeVisible();
    expect(await new AxeBuilder({ page }).include("dialog").analyze().then(result => result.violations)).toEqual([]);
    expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    const targets = await dialog.getByRole("button").evaluateAll(buttons => buttons.map(button => {
      const { width, height } = button.getBoundingClientRect();
      return Math.min(width, height);
    }));
    expect(Math.min(...targets)).toBeGreaterThanOrEqual(44);
    await mkdir("captures/fac-013", { recursive: true });
    await page.screenshot({ path: `captures/fac-013/${lang}-${info.project.name}-review.png` });
    const edit = dialog.getByRole("button", { name: ar ? "تعديل المسودة" : "Edit draft" });
    if (touch) await edit.tap();
    else await edit.press("Enter");
    await expect(amount).toBeFocused();
    await expect(notes).toHaveValue(note);
    expect(await new AxeBuilder({ page }).include("dialog").analyze().then(result => result.violations)).toEqual([]);
    await page.screenshot({ path: `captures/fac-013/${lang}-${info.project.name}-edit.png` });
    if (touch) await cancel.tap();
    else await cancel.press("Enter");
    await expect(open).toBeFocused();
    await open.click();
    await expect(amount).toHaveValue("");
    await expect(quantity).toHaveValue("");
    await expect(notes).toHaveValue("");
    await notes.fill(note);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("open-record")).toBeFocused();
    await page.getByTestId("open-record").press("Enter");
    await open.click();
    await expect(notes).toHaveValue("");
    expect(page.url()).not.toContain("?");
    expect(urls.join("\n")).not.toContain(encodeURIComponent(note));
    expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(note);
    for (const request of requests) {
      if (request.path === "/api/dashboard/session") expect(request.body).toBeNull();
      else {
        expect(request.path).toBe("/api/dashboard");
        expect([requestRead, attachmentRead]).toContainEqual(JSON.parse(request.body!));
      }
    }
    expect(errors).toEqual([]);
  });
}

test("Factory rechecks the parent independently of attachment permission and clears drafts on denial", async ({ page }) => {
  let parentAllowed = true;
  await page.route(path, route => {
    const command = route.request().postDataJSON();
    return parentAllowed && command.action === requestRead.action
      ? route.fulfill({ json: { id: "r1", status: "open" } })
      : route.fulfill({ status: 404, json: {} });
  });
  await page.goto("/factory");
  const dialog = page.getByRole("dialog");
  await dialog.getByTestId("drawer-language").click();
  const open = dialog.getByTestId("factory-quote-start");
  await open.click();
  await expect(dialog.getByText("Access permitted")).toHaveCount(0);
  await dialog.getByLabel("Total quote amount (SAR)").fill("10");
  await dialog.getByLabel("Quantity in units").fill("2");
  await dialog.getByLabel("Notes (optional)").fill(note);
  parentAllowed = false;
  await dialog.getByRole("button", { name: "Review draft" }).click();
  await expect(dialog.getByText("Request unavailable")).toBeVisible();
  await expect(open).toHaveCount(0);
  await expect(dialog.locator("input, textarea")).toHaveCount(0);
  await expect(dialog).not.toContainText(/\br1\b|\bf1\b|Synthetic FAC-013 notes/);
  await expect(dialog.getByRole("button", { name: "Back" })).toBeFocused();
  await page.screenshot({ path: `captures/fac-013/denied-${test.info().project.name}.png` });
});

test("Factory clears an open draft at session expiry and opens a blank draft after recovery", async ({ page }) => {
  await page.clock.install();
  await page.route("**/api/dashboard/session", async route => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: { ...response.headers(), "x-session-remaining-ms": "30000" },
    });
  });
  await page.goto("/factory");
  const dialog = page.getByRole("dialog");
  await dialog.getByTestId("drawer-language").click();
  const open = dialog.getByTestId("factory-quote-start");
  const notes = dialog.getByLabel("Notes (optional)");
  await open.click();
  await notes.fill(note);
  await page.clock.fastForward(31_000);
  const restart = dialog.getByTestId("restart-session");
  await expect(restart).toBeVisible();
  await expect(open).toHaveCount(0);
  await expect(dialog.locator("input, textarea")).toHaveCount(0);
  await expect(dialog).not.toContainText(note);
  await restart.click();
  await open.click();
  await expect(notes).toHaveValue("");
});
