// The settings while somebody works in them. A page in memory (happy-dom): no server, no browser, and nothing here says how it looks.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { afterEach, test } from "node:test";
import { Window } from "happy-dom";
import { act, createElement } from "react";
import { component } from "./fixtures/draw.ts";
import type { Coupon } from "../lib/coupons.ts";
import type { Enquiry } from "../lib/investment.ts";
import type { Consent, Investment, StoreStored } from "../lib/settings.ts";

const page = new Window({ url: "https://souqak.test/vendor/settings", width: 390, height: 844 });
for (const [name, value] of Object.entries({
  window: page, document: page.document, location: page.location, IS_REACT_ACT_ENVIRONMENT: true,
  addEventListener: page.addEventListener.bind(page), removeEventListener: page.removeEventListener.bind(page), requestAnimationFrame: page.requestAnimationFrame.bind(page),
})) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
const { createRoot } = await import("react-dom/client");
/** How often a page asked for its list again. */
const list = Object.assign(globalThis, { readAgain: 0 });
registerHooks({ resolve: (specifier, context, next) => specifier !== "next/navigation" ? next(specifier, context)
  : { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent("export const useRouter = () => ({ refresh() { globalThis.readAgain++; } })") } });

/** Every request waits here until the test answers it. "lost": the connection breaks. Another text: that refusal. */
let asked: { method: string; address: string; body: any; answer: (result: object | null | string) => Promise<void> }[] = [];
const moment = () => new Promise(done => setTimeout(done, 5));
globalThis.fetch = ((address: string, init: RequestInit) => new Promise<Response>((take, lose) => asked.push({
  method: init.method!, address, body: init.body ? JSON.parse(init.body as string) : undefined,
  answer: result => act(async () => {
    if (result === "lost") lose(new TypeError("network"));
    else take(typeof result === "string" ? Response.json({ error: result }, { status: 409 }) : Response.json({ result }));
    await moment();
  }),
}))) as typeof fetch;
/** The change that is on its way now. */
const sent = () => asked.filter(({ method }) => method !== "GET").at(-1) ?? assert.fail("nothing was sent");

let leave = async () => {};
afterEach(() => leave());
async function open(file: string, name: string, props: object) {
  const { [name]: Page } = await component(file), place = document.body.appendChild(document.createElement("div")), root = createRoot(place);
  leave = async () => { await act(async () => root.unmount()); place.remove(); asked = []; };
  await act(async () => root.render(createElement(Page, { lang: "en", account: "a1", store: "m1", ...props })));
}

const box = (id: string) => (document.getElementById(id) ?? assert.fail("no box " + id)) as HTMLInputElement;
const event = (name: string) => new page.Event(name, { bubbles: true, cancelable: true }) as unknown as Event;
/** As the keyboard does it. React listens at the box itself, so the text goes in below it. */
const type = (id: string, text: string) => act(async () => {
  let kind = Object.getPrototypeOf(box(id));
  while (!Object.getOwnPropertyDescriptor(kind, "value")) kind = Object.getPrototypeOf(kind);
  Object.getOwnPropertyDescriptor(kind, "value")!.set!.call(box(id), text);
  box(id).dispatchEvent(event("input"));
});
const press = (node: Element | null) => act(async () => { (node as HTMLElement ?? assert.fail("nothing to press")).click(); });
const button = (words: string) => [...document.querySelectorAll("button")].find(one => (one.getAttribute("aria-label") ?? one.textContent) === words) ?? null;
/** No press answers a question before somebody can have read it. */
const reading = () => act(async () => { await new Promise(done => setTimeout(done, 900)); });
/** Escape, as the browser does it: the key, then `cancel` at the window on top, then it closes. Where the page takes one of the first two, the window stays. The answer says which.
 * A phone's way back begins with `cancel`. Without a press since the last one Chrome leaves that out too and just closes. */
const escape = (from: "key" | "cancel" | "close" = "key") => act(async () => {
  const top = [...document.querySelectorAll("dialog")].filter(({ open }) => open).at(-1) ?? assert.fail("no window is open");
  const taken = (node: Element | null, event: object) => !node!.dispatchEvent(event as Event);
  if (from === "key" && taken(top.querySelector("button"), new page.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))) return "key";
  if (from !== "close" && taken(top, new page.Event("cancel", { cancelable: true }))) return "cancel";
  top.close();
  return "nothing";
});
const save = (id: string) => act(async () => { box(id).closest("form")!.dispatchEvent(event("submit")); });
const saysSaved = (id: string) => /Saved/.test(box(id).closest("form")!.querySelector(".said")!.textContent!);

// ---------------------------------------------------------------- What is typed while a save runs

const profile = { name: { en: "Shop" }, handle: "shop", description: null };
const stored = { page: { revision: "3", page: { profile, home: {} }, live: { revision: "1", page: { profile, home: {} } } }, place: null } as unknown as StoreStored;
const offer: Investment = { revision: "4", sharePercent: 10, goal: "a", targetMinor: null, takesOffers: false };
const consent: Consent = { sales: false, growth: false, orders: false, products: false, revision: "0", agreedAt: null };
const may = { page: true, seePlace: true, place: true, publish: true };

test("store details: words typed during a save stay, and the page does not call them saved", async () => {
  await open("store/settings-store", "StoreSettings", { first: stored, may });
  await type("store-name", "New shop ");
  await save("store-name");
  await type("store-description", "Typed meanwhile");
  await sent().answer({ ...stored.page, revision: "4", page: { profile: { ...profile, name: { en: "New shop" } }, home: {} } });
  assert.equal(box("store-description").value, "Typed meanwhile");
  assert.equal(saysSaved("store-name"), false);
  await save("store-name");
  assert.deepEqual([sent().body.revision, sent().body.page.profile.description], ["4", { en: "Typed meanwhile" }]);
  await sent().answer({ ...stored.page, revision: "5", page: { profile: { ...profile, name: { en: "New shop" }, description: { en: "Typed meanwhile" } }, home: {} } });
  assert.deepEqual([box("store-name").value, box("store-description").value, saysSaved("store-name")], ["New shop", "Typed meanwhile", true]);
  await type("store-name", "Newer");
  assert.equal(saysSaved("store-name"), false);
});

test("the investment offer: words typed during a save stay", async () => {
  await open("store/settings", "InvestmentProfile", { offer: { stored: offer }, consent: null, mayConsent: false });
  await type("offer-share", "20");
  await save("offer-share");
  await type("offer-goal", "Typed meanwhile");
  await sent().answer({ ...offer, revision: "5", sharePercent: 20 });
  assert.deepEqual([box("offer-share").value, box("offer-goal").value, saysSaved("offer-goal")], ["20", "Typed meanwhile", false]);
});

test("what investors see: a switch moved during a save stays where it is", async () => {
  await open("store/settings", "InvestmentProfile", { offer: null, consent, mayConsent: true });
  await press(box("seen-sales"));
  await save("seen-sales");
  await press(box("seen-orders"));
  await sent().answer({ ...consent, sales: true, revision: "1", agreedAt: "2026-12-25T09:00:00Z" });
  assert.deepEqual([box("seen-sales").checked, box("seen-orders").checked, saysSaved("seen-orders")], [true, true, false]);
});

test("appearance: a colour and a size chosen during a save stay, and the code box shows the colour in use", async () => {
  await open("store/settings-look", "LookSettings", { first: null });
  await press(document.querySelector("input[name=colour][value='#0d9251']"));
  await save("look-code");
  const { look } = sent().body;
  await type("look-code", "1FD195");
  await press(document.querySelector("input[name=size][value=large]"));
  await sent().answer(look);
  assert.equal(document.querySelector<HTMLInputElement>("input[name=size]:checked")?.value, "large");
  assert.equal(box("look-code").value, "1FD195");
  assert.match(box("look-code").parentElement!.querySelector<HTMLElement>(".dot")!.getAttribute("style")!, /1fd195/i);
  assert.equal(saysSaved("look-code"), false);
});

// ---------------------------------------------------------------- The coupons on a phone

const coupon: Coupon = { id: "c-1", name: "Winter", code: "WINTER", kind: "percent", value: 10, currency: "SAR", startsOn: "2026-12-01", endsOn: "2026-12-31", minimumMinor: null, useLimit: 100, personLimit: null,
  products: null, status: "running", used: 3, discountedMinor: 4500, revision: "2" };
const coupons = (more: object = {}) => open("store/coupons", "Coupons", { today: "2026-12-25", may: { write: true, publish: true }, shown: { view: "coupons", search: "", status: "", page: 1, size: 10, total: 1, rows: [coupon] }, ...more });

test("coupons at 390: every row is a card that names its values, so the state and the buttons are not beside the screen", async () => {
  await coupons();
  const style = document.head.appendChild(document.createElement("style"));
  // happy-dom knows no @container. The screen stands for the box here; tools/checks/coupons.mjs measures the real one.
  style.textContent = readFileSync(new URL("../components/store/coupons.module.css", import.meta.url), "utf8").replace("@container", "@media");
  const look = (node: Element | null) => page.getComputedStyle((node ?? assert.fail("not drawn")) as never);
  assert.equal(look(document.querySelector("table")).getPropertyValue("min-inline-size"), "");
  assert.deepEqual([look(document.querySelector("tbody tr")).display, look(document.querySelector("tbody td")).display], ["grid", "flex"]);
  const named = (node: Element | null) => node?.closest("td")?.getAttribute("data-l");
  assert.deepEqual([named(document.querySelector("[data-state]")), named(document.querySelector("[aria-label='Edit WINTER']")), named(document.querySelector("[aria-label='Stop WINTER']"))], ["Status", "Actions", "Actions"]);
  // Without a box display the browser forgets that it is a table, so the roles are written down.
  assert.deepEqual(["table", "tbody", "tbody tr", "tbody th", "tbody td"].map(tag => document.querySelector(tag)!.getAttribute("role")), ["table", "rowgroup", "row", "rowheader", "cell"]);
  style.remove();
});

// ---------------------------------------------------------------- The window of a coupon

async function newCoupon() {
  await coupons();
  await press(button("Add coupon"));
  for (const [name, text] of Object.entries({ name: "Snow", code: "SNOW", value: "10", endsOn: "2026-12-31" })) await type("coupon-" + name, text);
}

test("a new coupon that was changed after two lost answers: a draft is stored, so the page says so and reads its list again", async () => {
  await newCoupon();
  await save("coupon-name");
  await sent().answer("lost");
  await sent().answer("lost");
  await type("coupon-name", "Snow sale");
  await save("coupon-name");
  const before = list.readAgain;
  await sent().answer("conflict");
  const said = document.querySelector("dialog [role=alert]")!.textContent!;
  assert.match(said, /already saved as a draft/);
  assert.doesNotMatch(said, /Nothing was saved/);
  assert.deepEqual([list.readAgain - before, box("coupon-name").value], [1, "Snow sale"]);
});

const question = () => document.getElementById("leave-title")?.closest("dialog")?.open ?? false;
for (const [way, leave, taken] of [
  ["X", () => press(button("Close")), undefined], ["Escape", () => escape(), "key"], ["a phone's way back", () => escape("cancel"), "cancel"], ["a browser that does not ask the page", () => escape("close"), "nothing"],
] as const) test("a coupon's window with something typed in it asks before it closes: " + way, async () => {
  await newCoupon();
  assert.equal(await leave(), taken);
  assert.deepEqual([question(), document.activeElement?.textContent, box("coupon-name").closest("dialog")!.open], [true, "No, keep editing", true]);
  // Escape is an answer too, and it loses nothing.
  await escape();
  assert.deepEqual([question(), box("coupon-name").closest("dialog")!.open, box("coupon-name").value, box("coupon-code").value], [false, true, "Snow", "SNOW"]);
  await leave();
  await reading();
  await press(button("Yes, close without saving"));
  assert.deepEqual([document.querySelector("dialog"), asked.length], [null, 0]);
});

test("a coupon's window with nothing typed in it closes at once", async () => {
  await coupons();
  for (const leave of [() => press(button("Close")), () => escape(), () => escape("cancel"), () => escape("close")]) {
    await press(button("Add coupon"));
    assert.equal(document.querySelector("dialog")!.open, true);
    await leave();
    assert.equal(document.querySelector("dialog"), null);
  }
});

test("a coupon that is being saved takes no more words and does not close, because its window goes away with the answer", async () => {
  await newCoupon();
  await save("coupon-name");
  await type("coupon-name", "Snow sale");
  assert.equal(box("coupon-name").value, "Snow");
  for (const from of ["key", "cancel", "close"] as const) await escape(from);
  assert.deepEqual([question(), box("coupon-name").closest("dialog")!.open], [false, true]);
  await sent().answer({ coupon: { ...coupon, id: "c-2", name: "Snow", code: "SNOW", status: "draft", used: 0, discountedMinor: 0, revision: "1" } });
  assert.equal(document.querySelector("dialog"), null);
});

// ---------------------------------------------------------------- An investment request that changes while it is open here

const enquiry: Enquiry = { id: "e-1", interest: "growth", amount: "300,000", goal: "Growth", message: "Hello", state: "read", revision: "2", createdAt: "2026-12-20T22:30:00.000Z", chat: "c-9" };
async function decline() {
  await press(button("Decline request"));
  await reading();
  await press(button("Yes, decline it"));
}
/** Declining is refused, because the request is another one by now. */
async function late(now: Partial<Enquiry>) {
  await open("store/investment", "InvestmentRequest", { filter: { state: "", interest: "", page: 1 }, first: enquiry, may: { answer: true, write: false } });
  await decline();
  await sent().answer("stale");
  assert.deepEqual(sent().body, { action: "open" });
  await sent().answer({ ...enquiry, ...now });
  assert.match(document.querySelector("[role=alert]")!.textContent!, /so it was not declined/);
  assert.equal(button("Load the page again"), null);
}

test("a request that the investor withdrew meanwhile is shown as withdrawn, and nobody can decline it again and again", async () => {
  await late({ state: "withdrawn", revision: "3" });
  await reading();
  assert.deepEqual([document.querySelector("[data-state]")!.textContent, button("Decline request"), box("request-over").textContent, document.activeElement?.id],
    ["Withdrawn", null, "The investor withdrew this request.", "request-over"]);
});

test("a request that somebody else answered meanwhile can still be declined, with its new revision", async () => {
  await late({ state: "answered", revision: "3" });
  await decline();
  assert.deepEqual(sent().body, { action: "decline", revision: "3" });
  await sent().answer({ ...enquiry, state: "declined", revision: "4" });
  assert.deepEqual([document.querySelector("[data-state]")!.textContent, document.querySelector("[role=alert]")], ["Declined", null]);
});
