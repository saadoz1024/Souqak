// What a store needs before it can open, made by the same server functions that the pages use. For tests and local screen checks.
import { randomUUID } from "node:crypto";
import { changeProduct, createProduct } from "../../lib/server/products.ts";
import { publishSitePage, readSitePage, saveSitePage } from "../../lib/server/site.ts";
import { addSetting, readPage, savePage } from "../../lib/server/store-settings.ts";

const good = result => {
  if (!result.ok) throw Error("Test store: " + JSON.stringify(result));
  return result.value;
};

/** `as` and `database` come from openTestPeople. The steps of one store, for its owner. */
export async function readyStore({ as, database }, accountId, store) {
  const [{ permissions }] = await as(null, "SELECT permissions FROM souqak.memberships WHERE user_id=$1 AND merchant_id=$2", [accountId, store]);
  const owner = { accountId, merchantId: store, memberships: [{ userId: accountId, merchantId: store, active: true, permissions }],
    query: (sql, values) => database.query({ personId: accountId, businessId: store }, sql, values),
    transaction: work => database.transaction({ personId: accountId, businessId: store }, work) };
  let product;
  return {
    async website() {
      const page = good(await readPage(owner));
      good(await savePage(owner, page.revision, { profile: { handle: store, name: { ar: "بيت الخشب", en: "Wood House" } } }));
      const { revision, store: seen } = good(await saveSitePage(owner, "home", "0", { root: { props: { accent: "#674096" } }, content: [{ type: "Heading", props: { id: "t", value: "Hello" } }] }));
      good(await publishSitePage(owner, "home", revision, (seen ?? good(await readSitePage(owner, "home")).store).revision));
    },
    async draft() {
      product = good(await createProduct(owner, { nameAr: "كوب", nameEn: "Cup", descriptionAr: "كوب", descriptionEn: "Cup", priceMinor: 1200, currency: "SAR" }, randomUUID()));
    },
    publish: async () => good(await changeProduct(owner, product.id, "publish", product.revision)),
    shipping: async () => good(await addSetting(owner, "zone", randomUUID(), { country: "SA", priceMinor: 1500 })),
  };
}
