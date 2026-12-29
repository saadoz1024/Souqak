import { expect, test, type Locator, type Page, type Request, type Route } from "@playwright/test";

type Fixture = (page: Page, extraRows?: number) => Promise<{ lists: [string, string][] }>;
type Filter = "all" | "unread" | "favorite";
type Selection = { find: string; show: Filter };

const listPath = "/api/messages";
const detailPath = "/api/messages/synthetic-boxes";
const all: Selection = { find: "", show: "all" };
const mockGet = (request: Request, path: string) =>
  request.method() === "GET" && new URL(request.url()).pathname === path;

function requestSelection(url: string): [string, string] {
  const params = new URL(url).searchParams;
  return [params.get("find") ?? "", params.get("show") ?? "all"];
}

async function listAction(page: Page, selection: Selection, action: () => Promise<unknown>) {
  const result = page.waitForResponse((response) => {
    if (!mockGet(response.request(), listPath)) return false;
    const [find, show] = requestSelection(response.url());
    return find === selection.find && show === selection.show;
  });
  const [response] = await Promise.all([result, action()]);
  expect(response.status()).toBe(200);
  expect(await response.finished()).toBeNull();
}

async function refresh(
  page: Page,
  selection: Selection,
  whilePending?: () => Promise<void>,
  hasOpenThread = false,
) {
  const paths = hasOpenThread ? /^\/api\/messages(?:\/synthetic-boxes)?$/ : /^\/api\/messages$/;
  const urlMatches = (url: URL) => paths.test(url.pathname);
  const matches = (request: Request) => request.method() === "GET" && urlMatches(new URL(request.url()));
  const gate = Promise.withResolvers<void>();
  const arrived = Promise.withResolvers<Request>();
  const hold = async (route: Route) => {
    if (matches(route.request())) {
      arrived.resolve(route.request());
      await gate.promise;
    }
    await route.fallback();
  };
  await page.route(urlMatches, hold);
  const result = page.waitForResponse((response) => matches(response.request()), { timeout: 7000 });
  void result.catch(() => {});
  try {
    const [request] = await Promise.all([
      // The response waiter bounds the wait for the held request.
      Promise.race([arrived.promise, result.then((response) => response.request())]),
      page.evaluate(() => window.dispatchEvent(new Event("focus"))),
    ]);
    if (mockGet(request, listPath)) {
      expect(requestSelection(request.url())).toEqual([selection.find, selection.show]);
    }
    await whilePending?.();
    gate.resolve();
    const response = await result;
    expect(response.status()).toBe(200);
    expect(await response.finished()).toBeNull();
    // Let the response-driven changes paint before inspecting otherwise unchanged elements.
    await page.evaluate(() => new Promise<void>((done) =>
      requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  } finally {
    gate.resolve();
    await page.unroute(urlMatches, hold);
  }
}

async function onlyRow(shown: Locator, hidden: Locator) {
  await expect(shown).toBeVisible();
  await expect(hidden).toHaveCount(0);
}

export function registerInvestorRefreshSuccessChecks(mockInvestorReads: Fixture) {
  for (const lang of ["ar", "en"] as const) {
    const ar = lang === "ar";
    const labels = {
      boxes: ar ? /صناديق تجريبية/ : /Sample boxes/,
      fabrics: ar ? /أقمشة تجريبية/ : /Sample fabrics/,
      boxesTitle: ar ? "صناديق تجريبية" : "Sample boxes",
      search: ar ? "البحث في المحادثات" : "Search conversations",
      unread: ar ? "غير مقروءة" : "Unread",
      favorite: ar ? "المفضلة" : "Favorite",
      thread: ar ? "المحادثة المفتوحة" : "Open conversation",
      findBoxes: ar ? "صناديق" : "boxes",
      findFabrics: ar ? "أقمشة" : "fabrics",
    };

    async function setup(page: Page, extraRows = 0) {
      await page.setViewportSize({ width: 1366, height: 900 });
      const fixture = await mockInvestorReads(page, extraRows);
      const main = page.getByRole("main");
      const boxes = main.getByRole("button", { name: labels.boxes });
      const fabrics = main.getByRole("button", { name: labels.fabrics });
      const search = main.getByRole("searchbox", { name: labels.search });
      await listAction(page, all, () => page.goto(`/investor/conversations?lang=${lang}`));
      await expect(main).toHaveAttribute("lang", lang);
      await expect(boxes).toBeVisible();
      await expect(fabrics).toBeVisible();
      return { fixture, main, boxes, fabrics, search };
    }

    for (const show of ["unread", "favorite"] as const) {
      test(`INV-015 ${lang} successful focus refresh preserves the ${show} filter`, async ({ page }) => {
        const { fixture, main, boxes, fabrics } = await setup(page);
        const button = main.getByRole("button", { name: labels[show], exact: true });
        const [shown, hidden] = show === "unread" ? [boxes, fabrics] : [fabrics, boxes];
        const selection = { find: "", show };
        await listAction(page, selection, () => button.click());
        await expect(button).toHaveAttribute("aria-pressed", "true");
        await onlyRow(shown, hidden);
        const before = fixture.lists.length;

        await refresh(page, selection);

        expect(fixture.lists.slice(before)).toEqual([["", show]]);
        await expect(button).toHaveAttribute("aria-pressed", "true");
        await onlyRow(shown, hidden);
      });
    }

    test(`INV-015 ${lang} successful focus refresh preserves the list search and caret`, async ({ page }) => {
      const { fixture, boxes, fabrics, search } = await setup(page);
      const find = labels.findBoxes;
      const selection = { ...all, find };
      await listAction(page, selection, () => search.fill(find));
      await onlyRow(boxes, fabrics);
      await search.focus();
      await search.evaluate((element: HTMLInputElement) => element.setSelectionRange(2, 2));
      async function expectCaret() {
        await expect(search).toHaveValue(find);
        await expect(search).toBeFocused();
        await expect(search).toHaveJSProperty("selectionStart", 2);
        await expect(search).toHaveJSProperty("selectionEnd", 2);
      }
      await expectCaret();
      const before = fixture.lists.length;

      await refresh(page, selection);

      expect(fixture.lists.slice(before)).toEqual([[find, "all"]]);
      await onlyRow(boxes, fabrics);
      await expectCaret();
    });

    test(`INV-015 ${lang} successful focus refresh keeps a thread hidden by filter and list search open`, async ({ page }) => {
      const { main, boxes, fabrics, search } = await setup(page);
      await boxes.click();
      const thread = main.getByRole("region", { name: labels.thread });
      const heading = thread.getByRole("heading", { name: labels.boxesTitle, exact: true });
      await expect(heading).toBeVisible();
      const favorite = main.getByRole("button", { name: labels.favorite, exact: true });
      await listAction(page, { find: "", show: "favorite" }, () => favorite.click());
      const selection = { find: labels.findFabrics, show: "favorite" } as const;
      await listAction(page, selection, () => search.fill(selection.find));
      await onlyRow(fabrics, boxes);
      await expect(heading, "compound setup must retain the open thread").toBeVisible();

      await refresh(page, selection, async () => { await expect(heading).toBeVisible(); }, true);

      await expect(heading).toBeVisible();
      await expect(thread.getByText("Sample shipment is ready.", { exact: true })).toBeVisible();
      await expect(favorite).toHaveAttribute("aria-pressed", "true");
      await expect(search).toHaveValue(selection.find);
      await onlyRow(fabrics, boxes);
    });

    test(`INV-015 ${lang} successful focus refresh preserves the scrolled list`, async ({ page }) => {
      const { fixture, main } = await setup(page, 26);
      const subject = lang === "ar" ? "صناديق تجريبية" : "Sample boxes";
      const list = main.getByRole("list").filter({ has: page.getByRole("button", { name: new RegExp(subject) }) });
      const rows = list.getByRole("listitem");
      await expect(rows).toHaveCount(28);
      const order = await rows.allTextContents();
      const offset = await list.evaluate((element) => {
        element.scrollTop = Math.floor((element.scrollHeight - element.clientHeight) / 2);
        return element.scrollTop;
      });
      expect(offset, "synthetic list must have an internal desktop scroll offset").toBeGreaterThan(0);
      const before = fixture.lists.length;

      await refresh(page, all);

      expect(fixture.lists.slice(before)).toEqual([["", "all"]]);
      await expect(rows).toHaveCount(28);
      expect(await rows.allTextContents()).toEqual(order);
      await expect(list).toHaveJSProperty("scrollTop", offset);
    });
  }
}
