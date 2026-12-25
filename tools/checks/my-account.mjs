// The shopper's own account (W045, W046, W049, W050) and the store's returns in a real browser, on the embedded database.
//   npm run build && node tools/app-local.mjs 3150 tools/checks/my-account.mjs
// With SOUQAK_SHOTS=<folder> it also keeps pictures there. NOT RUN yet: it needs T2.2 and 2027-01-10-11-account.sql joined first.
// Not covered here: a return from asking to refund, which needs an order that arrived (tests/returns.mjs has the database part).
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { calm } from "./quick-presses.mjs";
import { launch, settle } from "../frames/gallery.mjs";

const out = process.env.SOUQAK_SHOTS, book = "/api/account/addresses";
const pages = ["/account", "/account/orders", "/account/payment", "/account/addresses"];
const runs = [["shopper", "ar", 1440], ["vendor", "en", 1440], ["shopper", "en", 390], ["vendor", "ar", 390]];

export default async function check({ origin, people }) {
  if (out) mkdirSync(out, { recursive: true });
  const browser = await launch(), failures = [], cookies = new Map();
  async function step(name, work) {
    try { await work(); console.log("ok   " + name); } catch (error) {
      failures.push(name);
      console.log(`FAIL ${name}\n     ${error.message.split("\n").slice(0, 8).join("\n     ")}`);
    }
  }
  async function open(who, address, lang = "en", width = 1440) {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 1024 : 844 }, reducedMotion: "reduce", ...(width < 500 && { isMobile: true, hasTouch: true }) });
    await context.addCookies([...(who ? cookies.get(who) : []), { name: "souqak-lang", value: lang, url: origin }]);
    context.setDefaultTimeout(8000);
    const page = await context.newPage(), errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", entry => entry.type() === "error" && errors.push(entry.text()));
    await page.goto(origin + address, { waitUntil: "networkidle" });
    await settle(page);
    return { page, errors, close: () => context.close() };
  }
  async function healthy(page, width, errors) {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    if (width < 500) assert.deepEqual(await page.locator("main button:visible, dialog[open] button:visible").evaluateAll(all =>
      all.filter(e => { const { width, height } = e.getBoundingClientRect(); return width < 43.5 || height < 43.5; }).map(e => e.textContent)), [], "every button is big enough for a finger");
    assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations.map(({ id, nodes }) => id + ": " + nodes[0].target), []);
    assert.deepEqual(errors, []);
  }
  for (const who of ["shopper", "vendor"]) {
    const context = await browser.newContext(), page = await context.newPage();
    await page.goto(origin + "/sign-in?next=%2Faccount", { waitUntil: "networkidle" });
    await page.fill("#email", people[who].email);
    await page.fill("#password", people[who].password);
    await page.press("#password", "Enter");
    await page.waitForURL(origin + "/account");
    cookies.set(who, (await context.cookies()).filter(({ name }) => name !== "souqak-lang"));
    await context.close();
  }
  /** A person's press: after the pause in which the page takes none. */
  const press = async button => { await calm(button); await button.click(); };
  const ask = (page, path, body) => page.evaluate(async ([path, account, body]) => {
    const answer = await fetch(path, { method: "POST", headers: { "X-Souqak-Account": account, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!answer.ok) throw Error(`${path}: ${answer.status} ${await answer.text()}`);
    return (await answer.json()).result;
  }, [path, people.shopper.accountId, body]);
  const place = (firstName, isDefault) => ({ key: crypto.randomUUID(), address: { country: "SA", firstName, lastName: "Person", region: "riyadh", city: "Riyadh", district: null, building: null,
    buildingType: "villa", postalCode: "12345", phone: "500000000", fullAddress: "Test street", isDefault } });

  for (const address of pages) await step(`a guest on ${address} signs in first and comes back`, async () => {
    const { page, close } = await open(null, address);
    assert.equal(new URL(page.url()).searchParams.get("next"), address);
    await close();
  });
  for (const [who, lang, width] of runs) for (const address of pages) await step(`${address} for the ${who}, ${lang}, ${width}`, async () => {
    const { page, errors, close } = await open(who, address, lang, width);
    assert.equal(await page.locator("main nav a[aria-current=page]").first().getAttribute("href"), address);
    if (out) await page.screenshot({ path: `${out}/${address.slice(1).replace("/", "-")}-${lang}-${width}.png`, fullPage: true });
    await healthy(page, width, errors);
    await close();
  });
  await step("the payment page says that no company is connected and has nothing to press that does nothing", async () => {
    const { page, close } = await open("shopper", "/account/payment");
    await page.getByText("No payment company is connected to Souqak yet").waitFor();
    assert.equal(await page.locator("section[aria-labelledby=panel-title] button").count(), 0);
    await close();
  });
  await step("an address becomes the default, and is deleted only after a question", async () => {
    const { page, errors, close } = await open("shopper", "/account/addresses");
    await ask(page, book, place("Firstone", true));
    await ask(page, book, place("Secondone", false));
    await page.reload({ waitUntil: "networkidle" });
    const card = name => page.locator("li").filter({ has: page.getByRole("heading", { name }) });
    await press(card("Secondone").getByRole("button", { name: /^Set as default/ }));
    await page.getByRole("status").getByText("Your default address has changed.").waitFor();
    await card("Secondone").getByText("Default", { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Secondone Person");
    await press(card("Secondone").getByRole("button", { name: /^Delete/ }));
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Keep the address");
    await healthy(page, 1440, errors);
    await press(page.getByRole("button", { name: "Delete address" }));
    await page.getByRole("status").getByText("The address is deleted.").waitFor();
    assert.equal(await card("Secondone").count(), 0);
    await close();
  });
  await step("a lost answer is not called done, and another account takes everything private away", async () => {
    const { page, close } = await open("shopper", "/account/addresses");
    const remove = async () => { await press(page.getByRole("button", { name: /^Delete: / }).first()); await press(page.getByRole("button", { name: "Delete address" })); };
    await page.route("**" + book + "/*", route => route.abort());
    await remove();
    await page.getByRole("alert").getByText("The connection broke").waitFor();
    await page.unroute("**" + book + "/*");
    await page.route("**" + book + "/*", route => route.fulfill({ status: 409, json: { error: "other_account" } }));
    await remove();
    await page.getByText("Another account is signed in on this browser now").waitFor();
    assert.equal(await page.getByText("Test street").count(), 0);
    await close();
  });
  for (const [lang, width] of [["ar", 1440], ["en", 390]]) await step(`the store's returns, ${lang}, ${width}`, async () => {
    const { page, errors, close } = await open("vendor", "/vendor/returns", lang, width);
    await page.locator("#returns-title").waitFor();
    if (out) await page.screenshot({ path: `${out}/vendor-returns-${lang}-${width}.png`, fullPage: true });
    await healthy(page, width, errors);
    await close();
  });
  await step("a shopper without a store does not see returns", async () => {
    const { page, close } = await open("shopper", "/vendor/returns");
    assert.equal(await page.locator("#returns-title").count(), 0);
    await close();
  });

  await browser.close();
  if (failures.length) throw Error(`${failures.length} failed: ${failures.join(", ")}`);
}
