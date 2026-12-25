// Components of the shop, without a browser: the payment step while its order is on its way, the short address in the address form, and an option's name in an order.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test, { mock } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { readShortAddress, shortAddressWords } from "../lib/short-address.ts";

// The real components. Next supplies the router and the names of the styles, so both are stood in for.
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/navigation") return { url: "stand-in:navigation", format: "module", shortCircuit: true };
    if (specifier.startsWith(".") && context.parentURL?.startsWith("file:")) {
      const url = new URL(specifier, context.parentURL);
      for (const extension of [".tsx", ".ts"])
        if (!/\.[a-z]+$/i.test(url.pathname) && existsSync(fileURLToPath(url) + extension)) return nextResolve(url.href + extension, context);
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === "stand-in:navigation") return { format: "module", source: "export const useRouter = () => ({ push() {}, replace() {}, refresh() {} });", shortCircuit: true };
    if (url.endsWith(".css")) return { format: "module", source: "export default {};", shortCircuit: true };
    if (!url.endsWith(".tsx")) return nextLoad(url, context);
    const fileName = fileURLToPath(url);
    const { outputText } = ts.transpileModule(readFileSync(fileName, "utf8"), { fileName, compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext } });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});
const { PaymentStep } = await import("../components/store/payment");
const { AddressForm } = await import("../components/store/address-form");
const { MyOrder } = await import("../components/store/my-order");
hooks.deregister();

type Props = Record<string, unknown> & { children?: ReactNode; onClick?: () => void; onChange?: (event?: unknown) => void; onSubmit?: (event: unknown) => void };
/** The properties of everything in the drawing that fits. */
const find = (node: ReactNode, fits: (props: Props) => boolean): Props[] => Array.isArray(node) ? node.flatMap(child => find(child, fits))
  : isValidElement<Props>(node) ? [...(fits(node.props) ? [node.props] : []), ...find(node.props.children, fits)] : [];
const address = { id: "a1", revision: "4", firstName: "Sara", lastName: "Test", fullAddress: "The first street", city: "Riyadh", postalCode: "12345" };
const review = { payment: "simulated", review: "f".repeat(64), coupon: { outcome: "ok", discountMinor: 500 }, lines: [{ availability: "sufficient", quantity: 1 }],
  itemsMinor: 1000, savingsMinor: 0, discountMinor: 500, shippingMinor: 0, taxMinor: 0, totalMinor: 500 };
const controls = (tree: ReactNode) => ({
  radios: find(tree, ({ type }) => type === "radio"), add: find(tree, props => props["aria-haspopup"] === "dialog"), remove: find(tree, ({ children }) => children === "Remove code"),
});

/** Presses every control of the choice, with or without the order on its way, and answers with the page after that. */
function press(sending: boolean) {
  const changes: unknown[] = [];
  let tree: ReactNode, pressed = false;
  renderToStaticMarkup(createElement(function Page() {
    tree = PaymentStep({
      lang: "en", owner: "me", addresses: [address, { ...address, id: "b1" }], address, review, asking: false, again() {}, refreshed() {}, lost() {},
      choice: { lines: [], delivery: "standard", method: "card", billing: null, coupon: "SAVE" }, change: (part: unknown) => { changes.push(part); },
    } as unknown as Parameters<typeof PaymentStep>[0]);
    if (pressed) return null;
    // While it is being drawn, because then what a press sets is drawn once more.
    pressed = true;
    if (sending) find(tree, ({ children }) => children === "Confirm payment")[0].onClick!();
    const { radios, add, remove } = controls(tree);
    for (const { onChange } of radios) onChange!();
    for (const { onClick } of [...add, ...remove]) onClick!();
    return null;
  }));
  const { radios, add, remove } = controls(tree), all = [...radios, ...add, ...remove];
  return { changes, count: [radios.length, add.length, remove.length], off: all.filter(props => props["aria-disabled"] === true).length,
    sent: find(tree, ({ children }) => children === "Sending…").length, form: find(tree, ({ title }) => title === "Add a new billing address").length };
}

test("while the order is on its way nothing of the choice changes, and it looks so", () => {
  // The order never gets its answer here. The drawn page is not in a document, so there is nothing to hold still either.
  const asked = mock.method(globalThis, "fetch", () => new Promise<Response>(() => {}));
  Object.assign(globalThis, { requestAnimationFrame: () => 0, document: { querySelectorAll: () => [], documentElement: { dataset: {} } } });
  const free = press(false);
  assert.deepEqual(free, { count: [6, 1, 1], off: 0, sent: 0, form: 1, changes: [
    { method: "google_pay" }, { method: "apple_pay" }, { method: "paypal" }, { method: "card" }, { billing: null }, { billing: "b1" }, { coupon: "" }] }, "each control does its work");
  assert.equal(asked.mock.callCount(), 0);
  assert.deepEqual(press(true), { count: [6, 1, 1], off: 8, sent: 1, form: 0, changes: [] });
  assert.equal(asked.mock.callCount(), 1, "one order is on its way");
});

/** Types into the short address and saves. Null: nothing is typed. */
function save(shortAddress: "optional" | "required" | undefined, typed: string | null, editing?: object) {
  const sent: Record<string, unknown>[] = [];
  mock.method(globalThis, "fetch", (_: string, init: RequestInit) => { sent.push(JSON.parse(init.body as string).address); return new Promise<Response>(() => {}); });
  let tree: ReactNode, typedIn = false, pressed = false;
  const at = (end: string) => find(tree, ({ id, htmlFor }) => String(id ?? htmlFor).endsWith(end));
  renderToStaticMarkup(createElement(function Page() {
    tree = AddressForm({ lang: "en", owner: "me", here: "/", saved() {}, lost() {}, shortAddress, editing } as unknown as Parameters<typeof AddressForm>[0]);
    const [box] = find(tree, ({ name }) => name === "shortAddress");
    if (box && typed !== null && !typedIn) { typedIn = true; box.onChange!({ target: { value: typed } }); }
    else if (!pressed) { pressed = true; find(tree, ({ onSubmit }) => !!onSubmit)[0].onSubmit!({ preventDefault() {} }); }
    return null;
  }));
  return { label: at("shortAddress").find(({ htmlFor }) => htmlFor)?.children, wrong: at("shortAddress-wrong")[0]?.children, sent: sent.map(address => address.shortAddress), calls: sent.length };
}

test("the form asks for the short address as the server wants it, and names it only where there is one or was one", () => {
  const optional = "Short National Address (optional)", required = "Short National Address", kept = { ...address, phone: "+966501234567", shortAddress: "ABCD1234" };
  assert.deepEqual(save("optional", "abcd ١٢٣٤"), { label: optional, wrong: undefined, sent: ["ABCD1234"], calls: 1 });
  assert.deepEqual(save("optional", "ABC1234"), { label: optional, wrong: shortAddressWords("invalid", "en"), sent: [], calls: 0 });
  assert.deepEqual(save("required", " "), { label: required, wrong: shortAddressWords("required", "en"), sent: [], calls: 0 });
  assert.deepEqual(save("required", "ABCD1234"), { label: required, wrong: undefined, sent: ["ABCD1234"], calls: 1 });
  assert.deepEqual(save("required", "\u2066ABCD 1234\u2069"), { label: required, wrong: undefined, sent: ["ABCD1234"], calls: 1 }, "pasted with marks that nobody sees");
  // A page that says nothing draws it too. A server that does not know the field refuses the whole address, so an empty one is left out.
  for (const editing of [undefined, { ...kept, shortAddress: null }]) for (const typed of [null, " "]) assert.deepEqual(save(undefined, typed, editing), { label: optional, wrong: undefined, sent: [undefined], calls: 1 });
  assert.deepEqual([null, "wxyz5678", ""].map(typed => save(undefined, typed, kept).sent), [["ABCD1234"], ["WXYZ5678"], [""]], "a saved one stays, changes or goes");
});

test("a short address is four letters, then four digits", () => {
  for (const typed of ["ABCD1234", "abcd1234", " ABCD 1234 ", "abcd-1234", "ABCD١٢٣٤", "ABCD۱۲۳۴"]) assert.equal(readShortAddress(typed), "ABCD1234", typed);
  // Pasted: the marks of a text's direction, and what else the server takes out (saudiShortAddress in lib/server/own-records.ts).
  for (const typed of ["\u200eABCD1234", "ABCD1234\u200f", "\u202bABCD1234\u202c", "\u2067ABCD\u200e1234\u2069", "\ufeffABCD\u200b1234", "(ABCD) 1234"]) assert.equal(readShortAddress(typed), "ABCD1234", encodeURI(typed));
  for (const typed of ["", "ABC1234", "ABCDE1234", "ABCD123", "ABCD12345", "1234ABCD", "ABCD12E4", "أبجد1234", "ßAB1234", "ABCD1234 x"]) assert.equal(readShortAddress(typed), null, typed);
  for (const lang of ["ar", "en"] as const) assert.notEqual(shortAddressWords("required", lang), shortAddressWords("invalid", lang));
  assert.deepEqual([shortAddressWords("invalid", "ar"), shortAddressWords("required", "ar")].map(words => /[\u0600-\u06ff]/.test(words)), [true, true]);
});

/** The page of an order with these parts. `noCancel`: the stores whose part the server no longer lets go. */
function myOrder(lang: "ar" | "en", parts: object[], noCancel: string[] = []) {
  const amounts = { itemsMinor: 1000, savingsMinor: 0, discountMinor: 0, shippingMinor: 0, taxMinor: 0, totalMinor: 1000 }, at = "2026-12-25T09:00:00.000Z";
  const stores = parts.map(part => ({ ...amounts, merchantId: "m", nameAr: "متجر", nameEn: "Store", status: "accepted", expectedOn: "2026-12-30", receivedAt: null, revision: "1", lines: [], steps: [{ status: "accepted", at }], ...part }));
  const order = { ...amounts, id: "ord-1", number: "SQ-1", status: "accepted", placedAt: at, paidAt: at, heldUntil: at, revision: "1", delivery: "standard", shipTo: { name: "Sara", phone: "+966501234567" },
    billTo: { name: "Sara", phone: "+966501234567" }, couponCode: null, payment: { provider: "simulated", method: "card", status: "succeeded" }, currency: "SAR", stores };
  return renderToStaticMarkup(createElement(MyOrder, { lang, categories: [], visitor: "shopper", owner: "me", count: 0, here: "/", order, why: null, pictures: {}, reasons: {}, noCancel } as unknown as Parameters<typeof MyOrder>[0]));
}

test("an option that is named in one language only shows that name in both", () => {
  /** What stands between the product's name and its quantity. */
  const option = (lang: "ar" | "en", optionAr: string | null, optionEn: string | null, optionId: string | null = "red") => {
    const line = { line: 1, productId: "p", slug: "chair", nameAr: "كرسي", nameEn: "Chair", optionId, optionAr, optionEn, quantity: 1, unitPriceMinor: 1000, originalPriceMinor: 1000, amountMinor: 1000, discountMinor: 0 };
    return myOrder(lang, [{ lines: [line] }]).split(lang === "ar" ? "كرسي" : "Chair")[1].split(lang === "ar" ? "الكمية" : "Quantity")[0].replace(/<[^>]*>/g, "");
  };
  assert.deepEqual([option("en", "أحمر", "Red"), option("ar", "أحمر", "Red")], ["Red", "أحمر"]);
  assert.deepEqual([option("en", "أحمر", ""), option("ar", "", "Red")], ["أحمر", "Red"]);
  assert.deepEqual([option("en", null, null, null), option("ar", null, null, null)], ["", ""], "a product without options has none");
});

test("a part that the server no longer lets go has no button to cancel it, although it is still new", () => {
  const cups = { merchantId: "cups", nameAr: "أكواب", nameEn: "Cups", status: "new" }, codes = { merchantId: "codes", nameAr: "رموز", nameEn: "Codes", status: "new" };
  for (const [lang, all, from, note] of [["ar", "إلغاء الطلب", "إلغاء طلب ", "يمكن إلغاء الطلب قبل أن يؤكده المتجر."], ["en", "Cancel order", "Cancel the order from ", "Orders can be cancelled before the store confirms."]] as const) {
    const drawn = (parts: object[], noCancel?: string[]) => {
      const page = myOrder(lang, parts, noCancel);
      return [...(page.match(/<button.*?<\/button>/g) ?? []).map(button => button.replace(/<[^>]*>/g, "")).filter(words => words === all || words.startsWith(from)), page.includes(note)];
    };
    const [cup, code] = lang === "ar" ? ["أكواب", "رموز"] : ["Cups", "Codes"];
    assert.deepEqual([drawn([cups]), drawn([cups, codes]), drawn([{ ...cups, status: "accepted" }])], [[all, true], [from + cup, from + code, true], [false]]);
    assert.deepEqual([drawn([codes], ["codes"]), drawn([cups, codes], ["codes"])], [[false], [from + cup, true]]);
  }
});
