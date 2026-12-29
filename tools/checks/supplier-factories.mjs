// Connected SUP-014 journey. Run with node tools/app-local.mjs 3194 tools/checks/supplier-factories.mjs.
import assert from "node:assert/strict";
import { factoryProfiles } from "../../lib/demo-factories.ts";
import { openBrowser } from "./supplier-browser.mjs";

const store = "directory-supplier";
const path = "/supplier/factories?store=" + store;
const defaultOrder = ["Cedar Compass", "Folded Dune", "Ink Pebble", "Kiln Moon", "Loom Tide", "Reed Spiral"];

export default async function check({ origin, people, addPerson, as, database }) {
  const admin = (sql, values) => as(null, sql, values);
  await admin("INSERT INTO souqak.stores (id, active, kind, label) VALUES ($1,true,'supplier','Directory Supplier')", [store]);
  const entitled = await addPerson("directoryReader");
  const homeOnly = await addPerson("directoryHomeOnly");
  for (const { accountId } of [entitled, homeOnly]) {
    await admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,ARRAY['supplier.order.read'])", [accountId, store]);
    await admin("INSERT INTO dashboard.entitlements VALUES ($1,$2,'supplier','home')", [accountId, store]);
  }
  await admin("INSERT INTO directory.entitlements VALUES ($1,$2,'supplier.factories.read')", [entitled.accountId, store]);
  for (const [index, { listed, ...profile }] of factoryProfiles.entries()) {
    const factoryStore = "directory-maker-" + (index + 1);
    await admin("INSERT INTO souqak.stores (id, active, kind, label) VALUES ($1,true,'factory',$2)", [factoryStore, profile.name.en]);
    // Exercise stable ties on both sorts and retain a distinct unlisted facet.
    if (profile.id === "ink-pebble") profile.leadDays = 8;
    if (profile.id === "reed-spiral") profile.minimumUnits = 48;
    if (profile.id === "ink-pebble") profile.city = factoryProfiles[0].city;
    await admin("INSERT INTO directory.profiles (merchant_id, kind, profile, active) VALUES ($1,'factory',$2,true)",
      [factoryStore, JSON.stringify(profile)]);
    if (listed) await admin("UPDATE directory.profiles SET listed=true, approved_revision=revision WHERE merchant_id=$1", [factoryStore]);
  }

  const { open, run, shot } = await openBrowser({ origin, world: { people } });
  await run({ "connected-directory": async () => {
    const at = await open("directoryReader", "en", 1366);
    const { page } = at;
    await at.go("/supplier/orders?store=" + store);
    await page.getByRole("link", { name: "Factories", exact: true }).click();
    await page.waitForURL(origin + path);
    await at.ready();
    const cards = page.getByTestId("factory-card");
    const names = () => cards.getByRole("heading").allTextContents();
    const city = page.getByLabel("City", { exact: true });
    const capability = page.getByLabel("Capability", { exact: true });
    const sort = page.getByLabel("Sort factories", { exact: true });
    const reset = page.getByRole("button", { name: "Clear filters" });
    const status = page.getByTestId("supplier-factories").getByRole("status");
    const selectionFits = select => select.evaluate(input => {
      const canvas = document.createElement("canvas").getContext("2d");
      const style = getComputedStyle(input);
      canvas.font = `${style.fontSize} ${style.fontFamily}`;
      const width = input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      return canvas.measureText(input.selectedOptions[0].text).width <= width;
    });

    assert.deepEqual(await names(), defaultOrder);
    assert.equal(await status.innerText(), "Matching factories 6");
    assert.equal(await city.locator("option").filter({ hasText: "Tabuk" }).count(), 0);
    assert.equal(await capability.locator("option").filter({ hasText: "Felt cutting" }).count(), 0);
    const response = await page.request.get(origin + path);
    assert.ok(response.ok());
    assert.match(response.headers()["cache-control"], /no-store/);
    assert.doesNotMatch(await response.text(), /felt-comet|Felt Comet|Felt cutting/);
    console.log("  1. Six listed profiles, unlisted fields absent from HTML and filter options");
    await sort.selectOption("leadDays");
    assert.deepEqual(await names(), ["Folded Dune", "Ink Pebble", "Cedar Compass", "Loom Tide", "Reed Spiral", "Kiln Moon"]);
    assert.equal(await selectionFits(sort), true);
    assert.equal(await reset.isVisible(), true);
    await shot(page, "sup-014-en-desktop", true);
    await sort.selectOption("minimumUnits");
    assert.deepEqual(await names(), ["Cedar Compass", "Kiln Moon", "Reed Spiral", "Loom Tide", "Ink Pebble", "Folded Dune"]);
    console.log("  2. Both numeric sorts preserve profile ID order for ties");

    await city.selectOption({ label: "Riyadh" });
    assert.deepEqual(await names(), ["Ink Pebble", "Folded Dune"]);
    await capability.selectOption({ label: "Cardboard die cutting" });
    assert.deepEqual(await names(), ["Folded Dune"]);
    assert.equal(await selectionFits(capability), true);
    await city.selectOption("");
    assert.deepEqual(await names(), ["Folded Dune"]);
    await city.selectOption({ label: "Taif" });
    assert.deepEqual(await names(), []);
    assert.equal(await status.innerText(), "No factories match these filters.");
    await reset.click();
    assert.deepEqual(await names(), defaultOrder);
    assert.equal(await city.evaluate(input => input === document.activeElement), true);
    console.log("  3. Independent and combined filters, empty intersection and reset");

    const trigger = cards.first().getByRole("button");
    await trigger.click();
    const profile = page.getByTestId("factory-profile");
    assert.equal(await profile.getByText("Wooden trays", { exact: true }).count(), 1);
    assert.equal(await profile.getByTestId("factory-profile-heading").evaluate(node => node === document.activeElement), true);
    await profile.getByTestId("factory-back").click();
    assert.equal(await trigger.evaluate(node => node === document.activeElement), true);
    console.log("  4. Open listed profile and return to the same card");

    for (const [lang, width] of [["ar", 390], ["ar", 1366], ["en", 390]]) {
      const device = await open("directoryReader", lang, width);
      await device.go(path);
      const arabic = lang === "ar";
      assert.equal(await device.page.getByTestId("supplier-factories").getAttribute("dir"), arabic ? "rtl" : "ltr");
      assert.equal(await device.page.getByTestId("factory-card").count(), 6);
      const deviceSort = device.page.getByLabel(arabic ? "ترتيب المصانع" : "Sort factories", { exact: true });
      await deviceSort.selectOption("leadDays");
      assert.equal(await selectionFits(deviceSort), true);
      assert.equal(await device.page.getByRole("button", { name: arabic ? "مسح عوامل التصفية" : "Clear filters" }).isVisible(), true);
      assert.ok(await device.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await shot(device.page, `sup-014-${lang}-${width < 500 ? "phone" : "desktop"}`, true);
      assert.deepEqual(device.errors, []);
      await device.context.close();
    }
    console.log("  5. Arabic and English desktop and phone, with full sort value and visible reset");

    const { rows } = await database.query({ personId: homeOnly.accountId, businessId: store },
      "SELECT dashboard.reader($1,'supplier','home') AS reader", [store], { readOnly: true });
    assert.equal(rows[0].reader, homeOnly.accountId);
    const denied = await open("directoryHomeOnly", "en", 1366);
    await denied.go(path);
    await denied.page.getByText("You do not have the right to open this page.", { exact: false }).waitFor();
    assert.equal(await denied.page.getByTestId("factory-card").count(), 0);
    const deniedResponse = await denied.page.request.get(origin + path);
    assert.doesNotMatch(await deniedResponse.text(), /Cedar Compass|cedar-compass/);
    assert.deepEqual(denied.errors, []);
    await denied.context.close();
    console.log("  6. Confirmed Supplier home right alone gives no directory data");

    await admin("UPDATE directory.profiles SET listed=false WHERE item->>'id'='cedar-compass'");
    await at.go(path);
    assert.deepEqual(await names(), defaultOrder.slice(1));
    console.log("  7. Withdrawing listing consent removes that profile on the next read");

    const hasNoDirectory = async (browser, address) => {
      await browser.go(address);
      await browser.page.getByText("You do not have the right to open this page.", { exact: false }).waitFor();
      assert.equal(await browser.page.getByTestId("factory-card").count(), 0);
      assert.doesNotMatch(await browser.page.content(), /Folded Dune|folded-dune/);
    };
    await hasNoDirectory(at, "/supplier/factories?store=test-one");
    const vendor = await open("vendor", "en", 1366);
    await hasNoDirectory(vendor, "/supplier/factories");
    assert.deepEqual(vendor.errors, []);
    await vendor.context.close();
    console.log("  8. A foreign store selection and a vendor-only account are refused");

    const guest = await open(null, "en", 1366);
    await guest.page.goto(origin + path);
    const signIn = new URL(guest.page.url());
    assert.equal(signIn.pathname, "/sign-in");
    assert.equal(signIn.searchParams.get("next"), path);
    assert.doesNotMatch(await guest.page.content(), /Folded Dune|folded-dune/);
    assert.deepEqual(guest.errors, []);
    await guest.context.close();
    console.log("  9. Signed-out visit redirects to sign-in without directory data");

    // Simulate an unavailable read on the isolated database, then restore the fixture grant.
    await admin("REVOKE EXECUTE ON FUNCTION directory.snapshot(text,text,text) FROM sq_app");
    try {
      await at.go(path);
      await page.getByText("This page could not be loaded just now.", { exact: true }).waitFor();
      assert.equal(await cards.count(), 0);
      assert.doesNotMatch(await page.content(), /Folded Dune|folded-dune/);
    } finally {
      await admin("GRANT EXECUTE ON FUNCTION directory.snapshot(text,text,text) TO sq_app");
    }
    await at.go(path);
    assert.deepEqual(await names(), defaultOrder.slice(1));
    console.log("  10. Failed database read shows a recoverable failure and no directory data");
    return at;
  } });
}
