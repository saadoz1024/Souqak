// SUP-020: read-only review and cancel through the real supplier factory entrance.
import assert from "node:assert/strict";
import { addManufacturing, makers, shop } from "../../tests/fixtures/manufacturing-stores.mjs";
import { openBrowser } from "./supplier-browser.mjs";

const factory = "sand-loom";
const directory = "/supplier/factories?store=" + shop;
const profile = directory + "&factory=" + factory;
const start = "/supplier/manufacturing?store=" + shop + "&factory=" + factory;

export default async function check({ origin, people, addPerson, as }) {
  const admin = (sql, values) => as(null, sql, values);
  const { join } = await addManufacturing(admin);
  const drafts = () => admin("SELECT * FROM manufacturing.requests WHERE merchant_id=$1 ORDER BY id", [shop]);
  const before = await drafts();
  const completed = new Set();
  const observers = [];
  const writes = [];
  const cases = {};

  for (const lang of ["ar", "en"]) {
    for (const width of [390, 1366]) {
      const name = ["review-cancel", lang, width].join("-");
      const { accountId } = await addPerson(name);
      await join(accountId);
      cases[name] = async () => {
        const at = await open(name, lang, width);
        const { page } = at;
        const t = (ar, en) => lang === "ar" ? ar : en;
        const button = (ar, en) => page.getByRole("button", { name: t(ar, en), exact: true });
        const next = button("التالي", "Next");
        const back = button("العودة", "Back");
        const cancel = page.getByRole("link", { name: t("إلغاء", "Cancel"), exact: true });
        const observeWrite = request => {
          const url = new URL(request.url());
          const method = request.method();
          if (url.origin === origin && !["GET", "HEAD", "OPTIONS"].includes(method)) writes.push(method + " " + url.pathname);
        };
        at.context.on("request", observeWrite);
        observers.push(() => at.context.off("request", observeWrite));
        let finished = false;
        try {
          await at.go(directory);
          await page.getByTestId("factory-card").filter({ hasText: makers[factory][lang] }).getByTestId("factory-open").click();
          const factoryProfile = page.getByTestId("factory-profile");
          await factoryProfile.getByRole("link", { name: t("ابدأ مسودة طلب تصنيع", "Start a manufacturing draft") }).click();
          await page.waitForURL(origin + start);
          await at.ready();

          const sku = page.locator("#draft-sku");
          const requirements = page.locator("#draft-requirements");
          const text = "فحص الجودة\nPack in sets";
          await sku.fill(name);
          await page.locator("#draft-quantity").fill("240");
          await next.click();
          await page.locator("#step-delivery:focus").waitFor();
          await requirements.fill(text);
          await rest(page);
          await next.click();
          await page.locator("#step-review:focus").waitFor();

          const review = page.locator('section[aria-labelledby="step-review"]');
          const needs = review.getByRole("region", { name: t("المنتج والمواصفات", "Product and specifications") });
          const delivery = review.getByRole("region", { name: t("التسليم والتغليف", "Delivery and packaging") });
          assert.equal(await needs.locator('[data-line="sku"] dd').textContent(), name);
          assert.equal(await delivery.locator('[data-line="requirements"] dd bdi').textContent(), text);
          await review.getByText(t("راجع ما كتبته قبل الحفظ.", "Check what you wrote before you save it."), { exact: true }).waitFor();
          await page.getByText(t("هذه المسودة لم تُرسل، ولا يراها أي مصنع.", "This draft is not sent, and no factory sees it."), { exact: false }).waitFor();
          const footer = page.locator("[data-draft] > fieldset + div");
          assert.deepEqual(await footer.getByRole("button").allTextContents(), [t("حفظ كمسودة", "Save as a draft"), t("العودة", "Back")]);
          assert.equal(await footer.getByRole("link").count(), 0);
          assert.equal(page.url(), origin + start);
          assert.deepEqual(await drafts(), before, "opening Review changes no draft");
          // The step change temporarily disables pointer hit testing across the page.
          await page.locator("html:not([data-hold])").waitFor({ state: "attached" });
          await sound(page, width, "main");

          await rest(page);
          await back.click();
          await page.locator("#step-delivery:focus").waitFor();
          assert.equal(await requirements.inputValue(), text);
          await rest(page);
          await back.click();
          await page.locator("#step-needs:focus").waitFor();
          assert.equal(await sku.inputValue(), name);
          await rest(page);
          assert.equal(await cancel.getAttribute("href"), profile);

          // Exercise the actual navigation prompt. Its native text is controlled by the browser.
          const cancelThroughPrompt = async proceed => {
            const prompt = page.waitForEvent("dialog", { timeout: 5_000 }).then(async dialog => {
              const type = dialog.type();
              await (proceed ? dialog.accept() : dialog.dismiss());
              return type;
            });
            const [type] = await Promise.all([prompt, cancel.press("Enter", { timeout: 5_000 })]);
            assert.equal(type, "beforeunload");
          };
          await cancelThroughPrompt(false);
          assert.equal(page.url(), origin + start);
          assert.equal(await sku.inputValue(), name);
          assert.equal(await requirements.inputValue(), text);
          await Promise.all([page.waitForURL(origin + profile), cancelThroughPrompt(true)]);
          await at.ready();
          await factoryProfile.getByRole("heading", { name: makers[factory][lang], exact: true }).waitFor();
          completed.add(name);
          finished = true;
          return at;
        } finally {
          if (!finished) await at.context.close();
        }
      };
    }
  }

  const { open, rest, run, sound } = await openBrowser({ origin, world: { people } });
  try {
    await run(cases);
  } finally {
    for (const detach of observers) detach();
  }

  assert.deepEqual(await drafts(), before, "Review and Cancel leave drafts unchanged after browser teardown");
  assert.deepEqual(writes, [], "Review and Cancel send no same-origin writes through browser teardown");
  assert.deepEqual([...completed].sort(), Object.keys(cases).sort(), "all four Review and Cancel cases must complete");
}
