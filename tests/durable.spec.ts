import { expect, test, type Page } from "@playwright/test";

const key = "souqak.demo.v1";

async function syncAgain(page: Page, event: "focus" | "pageshow") {
  const reads = await page.evaluate(
    async ({ key, event }) => {
      const get = IDBObjectStore.prototype.get;
      let reads = 0;
      IDBObjectStore.prototype.get = function (id) {
        if (this.name === "guest" && id === key) reads++;
        return get.call(this, id);
      };
      try {
        window.dispatchEvent(new Event(event));
        // The read acquires the real guest lock first. Wait for its completion,
        // then allow React to paint the resulting warning state.
        await navigator.locks.request(key, () => {});
        await new Promise<void>((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        );
        return reads;
      } finally {
        IDBObjectStore.prototype.get = get;
      }
    },
    { key, event },
  );
  expect(reads).toBeGreaterThan(0);
}

for (const action of ["edit", "clear"]) {
  test(
    "malformed import remains visible through focus and pageshow until " +
      action,
    async ({ page }) => {
      await page.addInitScript((k) => {
        if (!sessionStorage.getItem("seeded")) {
          localStorage.setItem(k, "{broken");
          sessionStorage.setItem("seeded", "1");
        }
      }, key);
      await page.goto("/?product=iphone");
      const alert = page.locator("main [role=alert]");
      await expect(alert).toBeVisible();
      for (const event of ["focus", "pageshow", "focus"] as const) {
        await syncAgain(page, event);
        await expect(alert).toBeVisible();
      }
      if (action === "edit") {
        await page.getByTestId("add-cart").click();
        await expect(page.getByTestId("cart")).toHaveAttribute(
          "data-count",
          "1",
        );
      } else {
        await page.getByTestId("cart").click();
        await page.getByTestId("clear-device").click();
        await page.getByTestId("confirm-clear").click();
        await expect(page.getByTestId("cleared")).toBeVisible();
        await page.keyboard.press("Escape");
      }
      await syncAgain(page, "pageshow");
      await expect(alert).toHaveCount(0);
      await page.reload();
      await syncAgain(page, "focus");
      await expect(alert).toHaveCount(0);
      await expect(page.getByTestId("cart")).toHaveAttribute(
        "data-count",
        action === "edit" ? "1" : "0",
      );
    },
  );
}

// Read the committed IndexedDB value without relying on React's badge or
// taking the Web Lock held by the test. No writes or storage mocks here.
async function committed(page: Page) {
  return page.evaluate(
    (k) =>
      new Promise<{ items: Record<string, number>; saved: string[] } | null>(
        (resolve, reject) => {
          const open = indexedDB.open(k, 1);
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction("guest", "readonly");
            const read = tx.objectStore("guest").get(k);
            tx.oncomplete = () => {
              db.close();
              resolve(read.result ? JSON.parse(read.result) : null);
            };
            tx.onabort = () => {
              db.close();
              reject(tx.error);
            };
          };
        },
      ),
    key,
  );
}

test("immediate reload before an edit can be granted replays it exactly once at commit", async ({
  page,
  context,
}) => {
  const holder = await context.newPage();
  await holder.goto("/");
  await page.addInitScript((k) => {
    // Observe the real write transaction. A successful put alone is not a commit.
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, id) {
      if (this.name === "guest" && id === k) {
        this.transaction.addEventListener(
          "complete",
          () => {
            sessionStorage.setItem("observed-commit", String(value));
          },
          { once: true },
        );
      }
      return put.call(this, value, id);
    };
  }, key);
  await page.goto("/?product=iphone");
  await page.getByTestId("language").click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await syncAgain(page, "focus");
  await holder.evaluate(
    (k) =>
      new Promise<void>((ready) => {
        void navigator.locks.request(
          k,
          () =>
            new Promise<void>((unlock) => {
              window.addEventListener("release-edit", () => unlock(), {
                once: true,
              });
              ready();
            }),
        );
      }),
    key,
  );
  try {
    await page.getByTestId("add-cart").click();
    await page.reload();
    expect(await committed(holder)).toBeNull();
    expect(
      await page.evaluate(() => sessionStorage.getItem("observed-commit")),
    ).toBeNull();
  } finally {
    await holder.evaluate(() =>
      window.dispatchEvent(new Event("release-edit")),
    );
  }
  await expect(page.getByTestId("cart")).toHaveAttribute("data-count", "1");
  const record = await committed(holder);
  expect(record?.items).toEqual({ iphone: 1 });
  expect(
    await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem("observed-commit") ?? "null"),
    ),
  ).toEqual(record);
  await expect(holder.getByTestId("cart")).toHaveAttribute("data-count", "1");
  await page.reload();
  await expect(page.getByTestId("cart")).toHaveAttribute("data-count", "1");
  expect(await committed(page)).toEqual(record);
});
