import { expect, test as base, type Page } from "@playwright/test";

const inventoryPath = "/api/vendor/inventory";
const cookieName = "souqak_stock_rehearsal";
const merchants = {
  cedar: {
    foreign: "dune-cup",
    published: [
      {
        id: "cedar-cup",
        productName: { ar: "كوب الأرز", en: "Cedar cup" },
        onHand: 7,
        revision: "1",
      },
      {
        id: "cedar-zero",
        productName: { ar: "صحن الأرز", en: "Cedar plate" },
        onHand: 0,
        revision: "2",
      },
      {
        id: "cedar-unknown",
        productName: { ar: "وعاء الأرز", en: "Cedar bowl" },
        onHand: null,
        revision: "0",
      },
    ],
  },
  dune: {
    foreign: "cedar-cup",
    published: [
      {
        id: "dune-cup",
        productName: { ar: "كوب الكثبان", en: "Dune cup" },
        onHand: 13,
        revision: "1",
      },
      {
        id: "dune-zero",
        productName: { ar: "صحن الكثبان", en: "Dune plate" },
        onHand: 0,
        revision: "3",
      },
      {
        id: "dune-unknown",
        productName: { ar: "وعاء الكثبان", en: "Dune bowl" },
        onHand: null,
        revision: "0",
      },
    ],
  },
} as const;
const copy = {
  ar: {
    dir: "rtl",
    digits: "ar-SA-u-nu-arab",
    unknown: "الكمية غير محددة",
    denied: "تعذّر الوصول إلى المخزون. افتحه مجددًا للتحقق من الجلسة.",
    unavailable: "المخزون غير متاح الآن.",
    reopen: "فتح المخزون مجددًا",
  },
  en: {
    dir: "ltr",
    digits: "en",
    unknown: "Quantity unknown",
    denied:
      "Inventory access could not be verified. Reopen inventory to check your session.",
    unavailable: "Inventory is unavailable right now.",
    reopen: "Reopen inventory",
  },
} as const;

type Merchant = keyof typeof merchants;
type Locale = keyof typeof copy;
type PublishedStock = (typeof merchants)[Merchant]["published"][number];

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error("Missing VEN-054 launcher input " + name);
  return value;
}

function loopbackOrigin(value: string) {
  const url = new URL(value);
  if (
    url.protocol !== "http:" ||
    url.hostname !== "127.0.0.1" ||
    !url.port ||
    value !== url.origin
  ) {
    throw new Error(
      "VEN-054 requires an explicit loopback HTTP origin and port",
    );
  }
  return url.origin;
}

async function select(
  merchant: Merchant,
  productId: string | null,
  expectedStatus = 204,
) {
  const control = loopbackOrigin(required("SOUQAK_VEN054_CONTROL_ORIGIN"));
  const response = await fetch(control + "/selection", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + required("SOUQAK_VEN054_CONTROL_KEY"),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ merchant, productId }),
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  expect(
    response.status,
    "fixture selection for " + merchant + "/" + (productId ?? "clear"),
  ).toBe(expectedStatus);
}

async function readStock(
  page: Page,
  origin: string,
  action: () => Promise<unknown>,
  expected: PublishedStock | 403 | 404,
  session: { name: string; pair: string } | null,
) {
  const [response] = await Promise.all([
    page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.origin === origin &&
        url.pathname === inventoryPath &&
        response.request().method() === "GET"
      );
    }),
    action(),
  ]);
  expect(response.url()).toBe(origin + inventoryPath);
  const request = response.request();
  expect((await request.headerValue("x-session-instance")) === null).toBe(true);
  const cookies = ((await request.headerValue("cookie")) ?? "")
    .split(";")
    .map((pair) => pair.trim());
  for (const name of [cookieName, demoCookieName(origin)]) {
    const matches = cookies.filter((pair) => pair.startsWith(name + "="));
    const correct =
      session?.name === name
        ? matches.length === 1 && matches[0] === session.pair
        : matches.length === 0;
    expect(correct, "inventory GET cookie check for " + name).toBe(true);
  }
  expect(await response.headerValue("cache-control")).toBe("no-store");
  const hasInstance = Boolean(await response.headerValue("x-session-instance"));
  if (typeof expected === "number") {
    expect(response.status()).toBe(expected);
    expect(hasInstance).toBe(false);
    expect(await response.text()).toBe("");
    return;
  }
  expect(response.status()).toBe(200);
  expect(hasInstance).toBe(true);
  expect(await response.json()).toEqual({
    productName: expected.productName,
    onHand: expected.onHand,
    revision: expected.revision,
  });
}

function demoCookieName(origin: string) {
  return "souqak-dashboard-preview-" + new URL(origin).port;
}

async function openPage(page: Page, origin: string, lang: Locale) {
  const response = await page.goto(origin + "/vendor/inventory?lang=" + lang);
  expect(response?.status()).toBe(200);
  await expect(page.locator("html")).toHaveAttribute("lang", lang);
  await expect(page.locator("html")).toHaveAttribute("dir", copy[lang].dir);
}

async function showStock(page: Page, lang: Locale, stock: PublishedStock) {
  await expect(
    page.getByRole("heading", {
      level: 2,
      name: stock.productName[lang],
      exact: true,
    }),
  ).toBeVisible();
  const quantity =
    stock.onHand === null
      ? copy[lang].unknown
      : new Intl.NumberFormat(copy[lang].digits, { useGrouping: false }).format(
          stock.onHand,
        );
  await expect(page.locator("main dd")).toHaveText(quantity);
}

async function showFailure(
  page: Page,
  lang: Locale,
  state: "denied" | "unavailable",
) {
  await expect(page.getByRole("status")).toHaveText(copy[lang][state]);
  await expect(page.locator("main h2, main dd")).toHaveCount(0);
}

const test = base.extend<{ readOnly: void }>({
  readOnly: [
    async ({ page }, use) => {
      let posts = 0;
      let errors = 0;
      page.on("request", (request) => {
        if (
          new URL(request.url()).pathname === inventoryPath &&
          request.method() === "POST"
        ) {
          posts++;
        }
      });
      page.on("pageerror", () => {
        errors++;
      });
      await use();
      expect(posts, "inventory POST requests").toBe(0);
      expect(errors, "uncaught page errors").toBe(0);
    },
    { auto: true },
  ],
});

test.use({ trace: "off", video: "off", screenshot: "off" });
test.skip(
  process.env.SOUQAK_VEN054_SCOPED !== "1",
  "Requires the disposable VEN-054 launcher",
);

for (const lang of ["ar", "en"] as const) {
  for (const merchant of ["cedar", "dune"] as const) {
    test(`scoped inventory reads for ${merchant} in ${lang}`, async ({
      page,
      context,
      baseURL,
    }, info) => {
      const origin = loopbackOrigin(baseURL ?? "");
      const value = required(
        "SOUQAK_VEN054_" + merchant.toUpperCase() + "_SESSION",
      );
      const session = { name: cookieName, pair: cookieName + "=" + value };
      await context.addCookies([
        {
          name: cookieName,
          value,
          url: origin + "/",
          httpOnly: true,
          sameSite: "Strict",
        },
      ]);
      const fixture = merchants[merchant];
      const open = () => openPage(page, origin, lang);
      const reopen = () =>
        page
          .getByRole("button", { name: copy[lang].reopen, exact: true })
          .click();
      for (const stock of fixture.published) {
        await select(merchant, stock.id);
        await readStock(page, origin, open, stock, session);
        await showStock(page, lang, stock);
        if (stock.onHand === 0 || stock.onHand === null) {
          const state = stock.onHand === 0 ? "zero" : "unknown";
          await page.screenshot({
            path: info.outputPath(state + ".png"),
            fullPage: true,
          });
        }
      }
      for (const state of ["draft", "missing"]) {
        await select(merchant, merchant + "-" + state);
        await readStock(page, origin, open, 404, session);
        await showFailure(page, lang, "unavailable");
      }
      const documentHandle = await page.evaluateHandle(() => document);
      await select(merchant, null);
      await readStock(page, origin, reopen, 403, session);
      await showFailure(page, lang, "denied");
      expect(
        await page.evaluate(
          (original) => original === document,
          documentHandle,
        ),
      ).toBe(true);

      const [positive] = fixture.published;
      await select(merchant, positive.id);
      await readStock(page, origin, reopen, positive, session);
      await showStock(page, lang, positive);
      expect(
        await page.evaluate(
          (original) => original === document,
          documentHandle,
        ),
      ).toBe(true);
      await documentHandle.dispose();

      await select(merchant, fixture.foreign, 403);
      await readStock(page, origin, open, 403, session);
      await showFailure(page, lang, "denied");
    });
  }

  for (const session of ["anonymous", "dashboard demo"] as const) {
    test(`scoped inventory denies ${session} in ${lang}`, async ({
      page,
      baseURL,
    }) => {
      const origin = loopbackOrigin(baseURL ?? "");
      let demoSession = null;
      if (session === "dashboard demo") {
        const demo = await page.request.post(
          origin + "/api/dashboard/session",
          {
            headers: { Origin: origin },
            maxRedirects: 0,
          },
        );
        expect(demo.status()).toBe(204);
        const name = demoCookieName(origin);
        const pair = demo.headers()["set-cookie"]?.split(";", 1)[0];
        expect(
          Boolean(
            pair?.startsWith(name + "=") && pair.length > name.length + 1,
          ),
          "dashboard bootstrap issued its loopback session cookie",
        ).toBe(true);
        demoSession = { name, pair: pair ?? "" };
      }
      await readStock(
        page,
        origin,
        () => openPage(page, origin, lang),
        403,
        demoSession,
      );
      await showFailure(page, lang, "denied");
    });
  }
}
