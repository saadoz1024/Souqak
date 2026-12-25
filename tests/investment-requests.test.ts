// The investment requests of a store: the filter in the address, the two steps, and what the pages draw. No server and no browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { component } from "./fixtures/draw.ts";
import { address, canDecline, chatWith, readFilter, states, stepEnquiry, type Enquiry, type Filter } from "../lib/investment.ts";

/** A page as the server draws it. A class that its styles do not have would show as "MISSING-". */
async function draw(name: string, props: object): Promise<string> {
  const html = renderToStaticMarkup(createElement((await component("store/investment"))[name], props));
  assert.doesNotMatch(html, /MISSING-/);
  return html;
}

/** Answers in order. A string: that refusal. "lost": the connection broke. */
function server(...answers: (object | string)[]) {
  const calls: { address: string; body: unknown }[] = [];
  const send = async (address: string, init: RequestInit) => {
    calls.push({ address, body: JSON.parse(init.body as string) });
    const next = answers.shift();
    if (next === "lost" || next === undefined) throw new TypeError("network");
    return typeof next === "string" ? Response.json({ error: next }, { status: 409 }) : Response.json({ result: next });
  };
  return { calls, send };
}

const everything: Filter = { state: "", interest: "", page: 1 };
const enquiry: Enquiry = {
  id: "e-1", interest: "growth", amount: "من 300 إلى 700 ألف ريال", goal: "التوسع", message: "نود مناقشة شراكة.", state: "read", revision: "2", createdAt: "2026-12-20T22:30:00.000Z", chat: "c-9",
  investor: { id: "i-1", name: { ar: "آفاق بنفسج", en: "Violet Horizon" } },
};
const list = (filter: Partial<Filter>, found: object, lang = "en") => draw("Investment", { lang, store: "m1", filter: { ...everything, ...filter }, found: { size: 10, total: 1, all: 1, investors: 1, items: [enquiry], ...found } });
const request = (more: Partial<Enquiry>, may = { answer: true, write: true }, filter: Partial<Filter> = {}) => draw("InvestmentRequest", { lang: "en", account: "a1", store: "m1", filter: { ...everything, ...filter }, first: { ...enquiry, ...more }, may });

test("a filter that the page does not offer counts as not chosen", () => {
  assert.deepEqual(readFilter({ state: " read ", interest: "growth", page: "3" }), { state: "read", interest: "growth", page: 3 });
  assert.deepEqual(readFilter({ state: "paid", interest: ["growth"], page: "0" }), everything);
  assert.equal(readFilter({ page: "2; drop" }).page, 1);
});

test("a request's address keeps the filter, the first page is not written", () => {
  assert.equal(address("m1", everything), "/vendor/investment?store=m1");
  assert.equal(address("m1", { state: "new", interest: "other", page: 2 }, "e-1"), "/vendor/investment/e-1?store=m1&state=new&interest=other&page=2");
  assert.equal(address("", {}, "a/b"), "/vendor/investment/a%2Fb");
});

test("the chat with the investor is asked for by its subject", () => {
  assert.equal(chatWith("m1", enquiry), "/vendor/conversations?store=m1&about=investment&id=c-9");
});

test("only declining sends the revision that the person saw", async () => {
  const { calls, send } = server({ ...enquiry, state: "read" }, { ...enquiry, state: "declined" });
  await stepEnquiry("a1", "m 1", enquiry, "open", send);
  const answer = await stepEnquiry("a1", "m 1", enquiry, "decline", send);
  assert.equal(answer.ok && answer.value.state, "declined");
  assert.deepEqual(calls, [
    { address: "/api/vendor/investment/m%201/enquiries/e-1", body: { action: "open" } },
    { address: "/api/vendor/investment/m%201/enquiries/e-1", body: { action: "decline", revision: "2" } },
  ]);
});

test("a lost answer is asked for once more, a refusal never", async () => {
  const lost = server("lost", { ...enquiry, state: "declined" });
  assert.equal((await stepEnquiry("a1", "m1", enquiry, "decline", lost.send)).ok, true);
  assert.deepEqual(lost.calls[0], lost.calls[1]);
  const twice = await stepEnquiry("a1", "m1", enquiry, "decline", server("lost", "lost").send);
  assert.equal(!twice.ok && twice.code, "unconfirmed");
  const old = server("stale", { ...enquiry, state: "declined" }), refused = await stepEnquiry("a1", "m1", enquiry, "decline", old.send);
  assert.equal(!refused.ok && refused.code, "stale");
  assert.equal(old.calls.length, 1);
});

test("what is over cannot be declined", () => {
  assert.deepEqual(states.filter(state => canDecline({ ...enquiry, state })), ["new", "read", "answered"]);
});

test("the list shows the investor's own words, the day in Riyadh and the way to the request", async () => {
  const html = await list({ state: "read", page: 2 }, { total: 11, all: 14, investors: 5 });
  assert.match(html, /Investment requests<strong>14<\/strong>/);
  assert.match(html, /Interested investors<strong>5<\/strong>/);
  assert.match(html, /<bdi>من 300 إلى 700 ألف ريال<\/bdi>/);
  assert.match(html, /Growth funding<\/span><\/td>/);
  assert.match(html, /data-state="read">In review</);
  assert.match(html, /21 December 2026/);
  assert.match(html, /href="\/vendor\/investment\/e-1\?store=m1&amp;state=read&amp;page=2" aria-label="View the request of Violet Horizon"/);
  assert.match(html, /Showing 11 to 11 of 11 results/);
  assert.match(html, /href="\/vendor\/investment\?store=m1&amp;state=read"[^>]*>Previous/);
  assert.doesNotMatch(html, />Next</);
  assert.match(await list({}, {}, "ar"), /آفاق بنفسج/);
});

test("all requests are one press away only while some are hidden", async () => {
  assert.match(await list({ interest: "growth" }, {}), /href="\/vendor\/investment\?store=m1"[^>]*>View all/);
  assert.doesNotMatch(await list({}, {}), /View all/);
});

test("an empty list says whether there is nothing at all or nothing that fits", async () => {
  const none = { items: [], total: 0 };
  assert.match(await list({}, { ...none, all: 0, investors: 0 }), /You have not received an investment request yet/);
  const fits = await list({ state: "new" }, { ...none, all: 4 });
  assert.match(fits, /Nothing matches/);
  assert.doesNotMatch(fits, /<table|Result pages/);
});

test("a request offers only what this person may do now", async () => {
  const all = await request({}, undefined, { interest: "growth", page: 2 });
  assert.match(all, /href="\/vendor\/investment\?store=m1&amp;interest=growth&amp;page=2"[^>]*>Back to/);
  assert.match(all, /href="\/vendor\/conversations\?store=m1&amp;about=investment&amp;id=c-9"/);
  assert.match(all, /<button type="button" class="button">Decline request/);
  const reader = await request({}, { answer: false, write: false });
  assert.doesNotMatch(reader, /conversations|Decline request/);
  assert.match(reader, /<button[^>]*disabled=""[^>]*aria-describedby="message-off"/);
  assert.match(reader, /id="message-off">Messages are not available now/);
  const closed = await request({}, { answer: true, write: false });
  assert.match(closed, /aria-describedby="message-off"/);
  assert.match(closed, /Decline request/);
});

test("a request that is over says so and cannot be declined again", async () => {
  for (const [state, words] of [["declined", "This request was declined."], ["withdrawn", "The investor withdrew this request."]] as const) {
    const html = await request({ state });
    assert.match(html, new RegExp(`role="status">${words}`));
    assert.doesNotMatch(html, /Decline request/);
  }
  assert.match(await request({}), /role="status"><\/p>/);
});

test("a request of another store leads back to the list", async () => {
  const html = await draw("NoRequest", { lang: "en", store: "m1" });
  assert.match(html, /Your store has no such request/);
  assert.match(html, /href="\/vendor\/investment\?store=m1"/);
});
