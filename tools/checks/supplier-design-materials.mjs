import assert from "node:assert/strict";
import { addManufacturing, shop } from "../../tests/fixtures/manufacturing-stores.mjs";
import { openBrowser } from "./supplier-browser.mjs";

export default async function check({ origin, people, addPerson, as }) {
  const { join } = await addManufacturing((sql, values) => as(null, sql, values));
  const { open, run } = await openBrowser({ origin, world: { people } });
  const cases = {};
  for (const lang of ["ar", "en"]) for (const width of [1366, 390]) {
    const name = `design-materials-${lang}-${width}`;
    await join((await addPerson(name)).accountId);
    cases[name] = async () => {
      const at = await open(name, lang, width);
      await at.go(`/supplier/manufacturing?store=${shop}&factory=sand-loom`);
      const ar = lang === "ar";
      const group = at.page.getByRole("group", { name: ar ? "صور المنتج" : "Product images", exact: true });
      const reason = group.locator("#draft-images-why");
      await reason.waitFor({ state: "visible" });
      assert.equal(await reason.innerText(), ar
        ? "لا يمكن إضافة صور إلى هذه المسودة، ولا يمكن إرفاق ملفات التصميم أو معاينتها."
        : "Images cannot be added to this draft. Design files cannot be attached or previewed.");
      const add = group.getByRole("button", { name: ar ? "إضافة صورة" : "Add image", exact: true });
      assert.ok(await add.isDisabled());
      assert.equal(await add.getAttribute("aria-describedby"), "draft-images-why");
      assert.equal(await group.locator("input, a, img, iframe, object, embed, video, canvas").count(), 0);
      assert.equal(await group.getByRole("button").count(), 1);
      return at;
    };
  }
  await run(cases);
}
