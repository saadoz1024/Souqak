// What the pages of Souqak's team send and read, without a browser and without a server.
import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { staffActions } from "../lib/membership.ts";
import { createPaymentTroubles } from "../lib/server/payment-troubles.ts";
import { send as answered, type Result } from "../lib/server/route.ts";
import { addContent, contactWrong, contentAddress, contentParts, editContent, fieldTrouble, formOf, kindOf, pictureMisfit, readContentPart, sameForm, serverName, slotsOf,
  slotWords, stepContent, toClock, toSend, uploadPicture, visible, type ContentRow, type FormKey } from "../lib/staff-content.ts";
import { amountIn, ask, changePerson, closeWithdrawal, decideListing, findPerson, isAccountNumber, lateStates, listingsAtOnce, mayOpen, moderateReview, moneyAddress, nameIn, needsRefresh, nextListings,
  otherName, placeKeys, readFirst, readLateState, readMoneyPart, readPage, readRequestState, readReviewState, requestStates, returnLate, reviewsAddress, reviewStates, rightGroups,
  rightWords, paidElsewhere, paymentTroubleText, solvePayment, staffPlaces, troublesCut, type LatePayment, type Listing, type PaymentTrouble, type Send, type StaffReview, type TeamPerson, type Trouble, type Withdrawal } from "../lib/staff-pages.ts";
import { component } from "./fixtures/draw.ts";

const account = "account-one", rights = [...staffActions];

type Call = { address: string; method: string | undefined; headers: unknown; body: unknown };
type Reply = Result<unknown> | "broken";
/** Answers one call after the other as our routes do, the last answer again for every further one, and writes down what was asked. */
function server(...answers: Reply[]) {
  const calls: Call[] = [];
  const send: Send = async (address, { method, headers, body } = {}) => {
    calls.push({ address, method, headers, body: typeof body === "string" ? JSON.parse(body) : body });
    const reply = answers[Math.min(calls.length, answers.length) - 1]!;
    if (reply === "broken") throw new TypeError("fetch failed");
    return answered(reply);
  };
  return { calls, send };
}
const done = (value: unknown): Reply => ({ ok: true, value });
const bodies = (calls: Call[]) => calls.map(call => call.body);
/** What a page reads from the address it was opened with. */
const given = (address: string, name: string) => new URL(address, "http://127.0.0.1").searchParams.get(name);

// ---------------------------------------------------------------- Rights and places

test("every right of the team has its words and stands in one group of a member's card", () => {
  assert.deepEqual(Object.keys(rightWords).sort(), [...rights].sort());
  assert.deepEqual(rightGroups.flatMap(group => group.rights).sort(), [...rights].sort());
  assert.deepEqual(rights.filter(right => rightWords[right]!.some(words => !words)), []);
});

test("a right that works on a list names the right that opens this list", () => {
  assert.deepEqual(Object.fromEntries(rights.map(right => [right, readFirst(right)]).filter(([, first]) => first)), {
    "staff.application.review": "staff.application.read", "staff.support.answer": "staff.support.read", "staff.support.assign": "staff.support.read",
    "staff.dispute.decide": "staff.dispute.read", "staff.dispute.assign": "staff.dispute.read", "staff.money.manage": "staff.money.read" });
});

test("a place opens with each of its rights and with no other", () => {
  const open = (...granted: string[]) => placeKeys.filter(key => mayOpen(granted, key));
  assert.deepEqual(open(...rights), placeKeys);
  assert.deepEqual(open(), []);
  assert.deepEqual(open("staff.support.read", "staff.dispute.decide", "staff.money.manage", "staff.application.review"), []);
  for (const key of placeKeys) for (const right of staffPlaces[key].needs) assert.deepEqual(open(right), [key], right);
});

// ---------------------------------------------------------------- Calls

test("a call names the account its page was opened for, and a read sends nothing else", async () => {
  const { calls, send } = server(done("saved"));
  assert.deepEqual(await ask("/api/staff/people", account, undefined, send), { ok: true, value: "saved" });
  assert.deepEqual(await ask("/api/staff/people", account, { on: true }, send), { ok: true, value: "saved" });
  assert.deepEqual(calls, [
    { address: "/api/staff/people", method: undefined, headers: { "X-Souqak-Account": account }, body: undefined },
    { address: "/api/staff/people", method: "POST", headers: { "Content-Type": "application/json", "X-Souqak-Account": account }, body: { on: true } }]);
});

test("without an answer a change may have been saved, and a read only failed", async () => {
  const trouble = async (body: object | undefined, send: Send) => { const answer = await ask("/api/staff/people", account, body, send); return answer.ok ? "ok" : answer.trouble; };
  const page: Send = async () => new Response("<html>Bad gateway</html>", { status: 502 });
  assert.deepEqual([await trouble({}, server("broken").send), await trouble({}, page)], ["unconfirmed", "unconfirmed"]);
  assert.deepEqual([await trouble(undefined, server("broken").send), await trouble(undefined, page)], ["unavailable", "unavailable"]);
});

test("what the server refuses is told apart, and the fields to repair come through", async () => {
  const refused = (reply: Reply) => ask("/api/staff/people", account, {}, server(reply).send), fields = { "title.ar": "required" };
  assert.deepEqual(await refused({ ok: false, code: "invalid", errors: fields }), { ok: false, trouble: "invalid", fields });
  for (const [code, trouble] of [["stale", "changed"], ["closed", "changed"], ["conflict", "changed"], ["not_ready", "not_ready"], ["denied", "denied"], ["signed_out", "signed_out"], ["other_account", "other_account"],
    ["own", "own"], ["beyond", "beyond"], ["last", "last"], ["published", "published"], ["in_use", "in_use"], ["missing", "missing"], ["unconfirmed", "unconfirmed"], ["a_new_code", "unavailable"]])
    assert.deepEqual(await refused({ ok: false, code: code! }), { ok: false, trouble, fields: {} }, code);
});

test("the way to read the list again stands beside the words when the list is old", () => {
  assert.deepEqual((["changed", "not_ready", "missing", "unconfirmed", "invalid", "denied", "signed_out", "unavailable"] as const).filter(needsRefresh), ["changed", "not_ready", "missing", "unconfirmed"]);
});

// ---------------------------------------------------------------- Addresses

test("the page of a list is a whole number from 1", () => {
  assert.deepEqual(["1", "7", "250"].map(readPage), [1, 7, 250]);
  for (const wrong of ["0", "-1", "1.5", "07", "x", "", "1234567", null, undefined, ["2"]]) assert.equal(readPage(wrong), 1, String(wrong));
});

test("each address of the money lists opens the list it was made for, and the open work has the shortest one", () => {
  for (const [part, states, read] of [["requests", requestStates, readRequestState], ["late", lateStates, readLateState]] as const) for (const state of states) for (const page of [1, 7]) {
    const address = moneyAddress(part, state, page);
    assert.deepEqual([readMoneyPart(given(address, "part")), read(given(address, "state")), readPage(given(address, "page"))], [part, state, page], address);
  }
  assert.deepEqual([moneyAddress("requests", "in_transfer"), moneyAddress("late", "to_return"), moneyAddress("payments"), moneyAddress("check")], ["/staff/money", "/staff/money?part=late", "/staff/money?part=payments", "/staff/money?part=check"]);
  assert.deepEqual(["payments", "check"].map(readMoneyPart), ["payments", "check"]);
  assert.deepEqual([readMoneyPart("salaries"), readRequestState("to_return"), readLateState("paid")], ["requests", "in_transfer", "to_return"]);
});

test("each address of the reviews opens the reviews it was made for", () => {
  for (const state of reviewStates) for (const page of [1, 3]) {
    const address = reviewsAddress(state, page);
    assert.deepEqual([readReviewState(given(address, "state")), readPage(given(address, "page"))], [state, page], address);
  }
  assert.deepEqual([reviewsAddress("all"), readReviewState("deleted")], ["/staff/reviews", "all"]);
});

test("each part of the content has an address of its own", () => {
  for (const part of contentParts) assert.equal(readContentPart(given(contentAddress(part), "part")), part);
  assert.deepEqual([contentAddress("home"), readContentPart("news")], ["/staff/content", "home"]);
});

// ---------------------------------------------------------------- What a decision sends

test("a product is approved without a reason and refused with one", async () => {
  const { calls, send } = server(done(null)), listing = { id: "cup/1", revision: "3" } as Listing;
  await decideListing(account, listing, "approve", "typed before the choice changed", send);
  await decideListing(account, listing, "refuse", "The picture shows another product.", send);
  assert.equal(calls[0]!.address, "/api/staff/listings/cup%2F1");
  assert.deepEqual(bodies(calls), [{ action: "approve", revision: "3" }, { action: "refuse", revision: "3", reason: "The picture shows another product." }]);
});

const picture = (id: string) => ({ id, width: 8, height: 8 });
test("a yes names the pictures that the page showed, also when there are none, and a refusal names none", async () => {
  const { calls, send } = server(done(null)), shown = { id: "cup-1", revision: "3", pictures: [picture("f-1"), picture("f-2")] } as Listing;
  await decideListing(account, shown, "approve", "", send);
  await decideListing(account, { ...shown, pictures: [] }, "approve", "", send);
  await decideListing(account, shown, "refuse", "Another product.", send);
  assert.deepEqual(bodies(calls), [{ action: "approve", revision: "3", pictures: ["f-1", "f-2"] }, { action: "approve", revision: "3", pictures: [] }, { action: "refuse", revision: "3", reason: "Another product." }]);
});

test("a review is hidden with a reason on one line and shown again without one", async () => {
  const { calls, send } = server(done(null)), review = { id: "r 1", revision: "4" } as StaffReview;
  await moderateReview(account, review, "  كلام مسيء\r\nللبائع \n\n وللمشترين ", send);
  await moderateReview(account, review, null, send);
  assert.equal(calls[0]!.address, "/api/staff/reviews/r%201");
  assert.deepEqual(bodies(calls), [{ action: "hide", revision: "4", reason: "كلام مسيء للبائع وللمشترين" }, { action: "show", revision: "4" }]);
});

test("a change of rights names one right, and the end of all rights names none", async () => {
  const { calls, send } = server(done(null)), person = { personId: "account-two", version: "9" };
  await changePerson(account, person, "give", "staff.money.read", send);
  await changePerson(account, person, "end", undefined, send);
  assert.deepEqual(bodies(calls), [{ ...person, action: "give", permission: "staff.money.read" }, { ...person, action: "end" }]);
});

// ---------------------------------------------------------------- Names on the pages

const { Listings } = await component("store/staff-listings"), { ReviewList } = await component("store/staff-reviews"), { ContentList } = await component("store/staff-content");
test("a name that was written in one language stands on every page, whichever language the page has", () => {
  const at = "2026-12-25T10:00:00.000Z";
  // Nobody wrote the other one: the database says null, some answers say "".
  for (const lang of ["ar", "en"]) for (const [nameAr, nameEn] of [["كوب", null], ["كوب", ""], [null, "Cup"], ["", "Cup"]] as const) {
    const name = nameAr || nameEn, second = (one: string | null) => one && one + " 2", about = { id: "x-1", revision: "1" };
    const row = { ...about, published: true, position: 1, titleAr: nameAr, titleEn: nameEn, updatedAt: at }, topic = { ...row, id: "x-2", titleAr: second(nameAr), titleEn: second(nameEn) };
    for (const [page, props, names] of [
      [Listings, { first: { isOn: true, products: [{ ...about, nameAr, nameEn, slug: "x", number: 1, category: "home", descriptionAr: null, descriptionEn: null, priceMinor: 100, originalPriceMinor: null, storeId: "shop-a", sentAt: at, own: false }] },
        more: false, maySwitch: true, now: at }, [name]],
      [ReviewList, { state: "all", found: { total: 1, page: 1, size: 10, reviews: [{ ...about, stars: 4, text: null, optionAr: second(nameAr), optionEn: second(nameEn), writtenAt: at, editedAt: null, answer: null, helpful: 0, notHelpful: 0,
        hiddenReason: null, photos: [], product: { slug: "x", nameAr, nameEn } }] } }, [name, name + " 2"]],
      [ContentList, { part: "articles", rows: [{ ...row, topicId: topic.id }], topics: [topic], history: [], now: at }, [name, name + " 2"]],
    ] as const) {
      const html = renderToStaticMarkup(createElement(page, { lang, account, ...props }));
      for (const one of names) assert.match(html, new RegExp(`>${one}<`), `${(page as { name: string }).name}, ${lang}`);
    }
  }
});

// ---------------------------------------------------------------- The people of the team, with the reads of T2.8 and without them

const { People, AddMember } = await component("store/staff-people"), { ListingsUnseen, ListingWindow } = await component("store/staff-listings");
const member = (personId: string, more: Partial<TeamPerson> = {}): TeamPerson => ({ personId, active: true, permissions: ["staff.money.read"], version: "3", history: [], ...more });
const team = (lang: "ar" | "en", people: TeamPerson[]): string => renderToStaticMarkup(createElement(People, { lang, people, account, granted: rights }));
const cards = (html: string) => [...html.matchAll(/aria-label="(?:الصلاحيات والسجل|Rights and history): ([^"]*)"/g)].map(([, name]) => name);

test("a member is known by name and email, and by the account number where one of them is not known", () => {
  const people = [member("account-two", { name: "سارة", email: "sara@example.com" }), member("account-three", { name: "Omar", email: null }),
    member("account-four", { name: null, email: "four@example.com" }), member("account-five", { name: null, email: null })];
  for (const lang of ["ar", "en"] as const) {
    const html = team(lang, people);
    assert.deepEqual(cards(html), [["سارة", "sara@example.com"], ["Omar", "account-three"], ["account-four", "four@example.com"], ["account-five"]].map(one => one.join(lang === "ar" ? "، " : ", ")));
    assert.doesNotMatch(html, /do not reach this page yet|لا تصل الأسماء/);
  }
});

test("while the server sends no names, each member is known by number and the page says why", () => {
  for (const [lang, says] of [["ar", "لا تصل الأسماء"], ["en", "do not reach this page yet"]] as const) {
    const html = team(lang, [member("account-two")]);
    assert.deepEqual(cards(html), ["account-two"]);
    assert.ok(html.includes(says), lang);
  }
});

test("a search stands in a member's history in the reader's language, with the name of whoever searched", () => {
  const history = [{ actor: "account-two", action: "look", note: null, at: "2026-12-25T10:00:00.000Z" }];
  const people = [member("account-two", { name: "سارة", email: null }), member("account-three", { name: "Omar", email: null, history })];
  for (const [lang, says] of [["ar", "عُثر على هذا الحساب ببريده الإلكتروني"], ["en", "This account was found by its email"]] as const) {
    const line = /<ul class="history">(.*?)<\/ul>/s.exec(team(lang, people))![1]!;
    assert.ok(line.includes(says) && line.includes(">سارة<") && !line.includes("look"), line);
  }
});

test("a new member is found by email where the server can, and no right can be chosen before somebody is found", () => {
  const work = { blocked: false, busy: null, refused: null };
  const seen = (byEmail: boolean) => {
    const html: string = renderToStaticMarkup(createElement(AddMember, { lang: "en", people: [], account, granted: rights, work, byEmail, closed() {} }));
    return [html.includes('type="email"'), html.includes("<select"), /<button type="submit"[^>]*>([^<]*)</.exec(html)?.[1]];
  };
  assert.deepEqual([seen(true), seen(false)], [[true, false, "Find the account"], [false, true, "Add the member"]]);
});

test("a search sends the email in the body only, tells who joined meanwhile, and never says that something may have been saved", async () => {
  const left = member("account-two", { name: "سارة", email: "sara@example.com", active: false, version: "7" }), back = { ...left, active: true };
  const { calls, send } = server(done(left), done(null), done(back), done(back), "broken", { ok: false, code: "invalid", errors: { email: "invalid" } });
  const find = (listed: TeamPerson[] = []) => findPerson(account, "sara@example.com", listed, send), no = (trouble: Trouble, fields = {}) => ({ ok: false, trouble, fields });
  assert.deepEqual([await find(), await find(), await find(), await find([left]), await find(), await find()],
    [{ ok: true, value: left }, no("missing"), no("changed"), { ok: true, value: back }, no("unavailable"), no("invalid", { email: "invalid" })]);
  assert.deepEqual([calls[0]!.address, calls[0]!.method, calls[0]!.body], ["/api/staff/people/find", "POST", { email: "sara@example.com" }]);
});

test("the window of a product shows the pictures that a yes covers, and offers only a refusal while one is being scanned", () => {
  const work = { blocked: false, busy: null, refused: null, refreshing: false }, product = { id: "x-1", revision: "1", nameAr: "كوب", nameEn: "Cup", category: "home", priceMinor: 100, originalPriceMinor: null, storeId: "shop-a", own: false } as Listing;
  const seen = (more: Partial<Listing>) => {
    const html: string = renderToStaticMarkup(createElement(ListingWindow, { lang: "en", product: { ...product, ...more }, account, work, words: "", type() {}, closed() {}, decided() {} }));
    return [[...html.matchAll(/<img [^>]*src="([^"]*)"/g)].map(([, src]) => src), html.includes("Approve and publish"), html.includes(">Refuse<"), html.includes("do not reach this page yet")];
  };
  assert.deepEqual(seen({ pictures: [picture("f-1"), picture("f-2")], scanning: 0 }), [["/api/files/f-1", "/api/files/f-2"], true, true, false]);
  assert.deepEqual(seen({ pictures: [picture("f-1")], scanning: 1 }), [["/api/files/f-1"], false, true, false]);
  assert.deepEqual(seen({}), [[], true, true, true]);
});

test("who may only turn the product check has the switch once the server tells how it stands", () => {
  const html = (isOn?: boolean): string => renderToStaticMarkup(createElement(ListingsUnseen, { lang: "en", account, isOn }));
  assert.deepEqual([undefined, true, false].map(isOn => /<input[^>]*role="switch"[^>]*>/.exec(html(isOn))?.[0].includes("checked") ?? null), [null, true, false]);
});

// ---------------------------------------------------------------- Payments with a problem

const { PaymentTroubles, RefusedRefund } = await component("store/staff-money");
const trouble = (problem: string, more: Partial<PaymentTrouble> = {}): PaymentTrouble =>
  ({ problem, key: null, eventId: null, orderId: "order-" + problem, provider: "test", reference: "pay-1", amountMinor: 1250, currency: "SAR", at: "2026-12-25T10:00:00.000Z", ...more });
/** Each problem as the database names it, three amounts that can go back, and a problem that this page does not know yet. */
const troubles = [
  trouble("refund_refused", { key: "return:r-1:0" }), trouble("refund_unanswered", { key: "return:r-2:0" }), trouble("payment_unanswered"),
  ...["e-1", "e-2", "e-3"].map(eventId => trouble("other_amount", { eventId, orderId: "order-" + eventId })),
  trouble("only_at_company", { eventId: "e-4" }), trouble("only_at_company", { eventId: "e-5", orderId: "order-e-5", amountMinor: 0 }), trouble("a_later_problem"),
];
const list = (lang: "ar" | "en", some = troubles, maySolve = true): string => renderToStaticMarkup(createElement(PaymentTroubles, { lang, found: { troubles: some }, account, maySolve }));
const linesOf = (html: string) => [...html.matchAll(/<li\b.*?<\/li>/gs)].map(([line]) => line);
const buttonsOf = (html: string) => [...html.matchAll(/<button\b[^>]*aria-label="([^"]*)"[^>]*>([^<]*)<\/button>/g)].map(([, name, words]) => [name, words]);

test("a refused refund and every other amount have one button, and no other problem has one", () => {
  for (const [lang, words, order] of [["ar", { refund_refused: "اطلب الإعادة مجددًا", other_amount: "أعد المبلغ" }, "، الطلب "], ["en", { refund_refused: "Ask again", other_amount: "Send it back" }, ", order "]] as const) {
    const html = list(lang), press = words as Record<string, string>;
    assert.deepEqual(linesOf(html).map(buttonsOf), troubles.map(({ problem, orderId }) => press[problem] ? [[press[problem] + order + orderId, press[problem]]] : []));
    assert.equal(html.split("<button").length - 1, 4, "and none beside the lines");
    assert.doesNotMatch(html, /MISSING/);
  }
});

test("an amount that only the company can send back stays in the list and says why", () => {
  const only = troubles.filter(({ problem }) => problem === "only_at_company");
  for (const [lang, sent, nothing, stays] of [
    ["ar", "أُعيد مبلغ آخر من هذه الدفعة أو هو في طريقه، فلا يُعاد هذا أيضًا من هنا.", "ذكرت الشركة مبلغ 0، فلا يوجد ما يُعاد.", "راجع الدفعة لدى شركة الدفع. يبقى هذا السطر هنا، لأن سوقك لا يستطيع إغلاقه."],
    ["en", "Another amount of this payment went back or is on its way, so this one cannot be sent back from here as well.", "The company named an amount of 0, so there is nothing to send back.",
      "Look at the payment at the payment company. This line stays here, because Souqak cannot close it."]] as const) {
    const lines = linesOf(list(lang, only));
    assert.deepEqual(lines.map(line => [line.includes(sent), line.includes(nothing), line.includes(stays), line.includes("<button")]), [[true, false, true, false], [false, true, true, false]], lang);
  }
});

test("a refund without an answer says that Souqak keeps asking, so that nobody sends the money a second time by hand", () => {
  for (const [lang, says] of [["ar", "يواصل سوقك الطلب. لا تُعد المبلغ يدويًا لدى شركة الدفع."], ["en", "Souqak keeps asking. Do not send it back at the company by hand."]] as const)
    assert.deepEqual(linesOf(list(lang)).filter(line => line.includes(says)).map(line => line.includes("order-refund_unanswered")), [true], lang);
});

test("who may only read the payments has no button, and hears of the missing right only where a button would stand", () => {
  const html = list("en", troubles, false);
  assert.equal(linesOf(html).length, troubles.length);
  assert.doesNotMatch(html, /<button/);
  assert.deepEqual([html.includes("You may only read."), html.split("Needs another right").length - 1], [true, 4]);
  assert.doesNotMatch(list("en", troubles.filter(({ problem }) => problem === "only_at_company"), false), /You may only read|Needs another right/);
});

/** The real route of the payments, with a member of the team whose database writes down what it was asked. */
function paymentRoute(granted: string[], answer: Record<string, unknown> = { outcome: "ok", refund: { key: "k", state: "waiting", amountMinor: 1250, currency: "SAR" } }) {
  const asked: unknown[][] = [], origin = "http://127.0.0.1";
  const query = async (sql: string, params: unknown[]) => { asked.push([/souqak\.(\w+)\(/.exec(sql)?.[1], ...params]); return { rows: [{ answer }] }; };
  const route = createPaymentTroubles({ origin, who: { staff: async () => ({ accountId: account, granted, query }) } } as unknown as Parameters<typeof createPaymentTroubles>[0]);
  const send: Send = (address, init = {}) => route(new Request(origin + address, { ...init, headers: { ...init.headers as Record<string, string>, host: "127.0.0.1", origin } }));
  return { asked, send };
}

test("each button asks for its own line, through the route to the function that does it", async () => {
  const { asked, send } = paymentRoute(rights);
  for (const one of troubles.filter(({ problem }) => problem === "refund_refused" || problem === "other_amount")) assert.equal((await solvePayment(account, one, send)).ok, true, one.orderId);
  assert.deepEqual(asked, [["money_refund_again", "return:r-1:0"], ...["e-1", "e-2", "e-3"].map(event => ["money_return_other_amount", "test", event])]);
  // Somebody was faster, or our own amount came in between.
  assert.deepEqual(await solvePayment(account, troubles[3]!, paymentRoute(rights, { outcome: "conflict" }).send), { ok: false, trouble: "changed", fields: {} });
});

/** What the window of a refused refund offers, as it opens. */
const refusedWindow = (lang: "ar" | "en", more: Partial<PaymentTrouble>): string => renderToStaticMarkup(createElement(RefusedRefund, { lang, refund: trouble("refund_refused", { key: "return:r-1:0", ...more }), account,
  work: { busy: "", blocked: false, refused: null, done: "", refreshing: false, work: async () => true, reload() {}, forget() {} }, here: "/", closed() {} }));

test("a refused refund that went back another way is recorded in place of asking again, once the server can do it", async () => {
  for (const [lang, words] of [["ar", "عاد المبلغ بطريقة أخرى"], ["en", "It went back another way"]] as const) {
    assert.ok(refusedWindow(lang, { byHand: true }).includes(words), lang);
    for (const more of [{}, { byHand: false }]) assert.ok(!refusedWindow(lang, more).includes(words), lang + ": no button that cannot work");
  }
  // Until it is recorded, nobody may think that asking here and sending there are both needed.
  assert.match(paymentTroubleText(troubles[0]!, "en"), /Do not send it on the company's own page as well\./);
  const { asked, send } = paymentRoute(rights), line = { ...troubles[0]!, byHand: true };
  assert.equal((await paidElsewhere(account, line, "  Sent on the company's page,\n number 12 ", send)).ok, true);
  assert.deepEqual(asked, [["money_refund_paid_elsewhere", "return:r-1:0", "Sent on the company's page, number 12"]]);
  // Somebody asked again meanwhile: nothing is recorded.
  assert.deepEqual(await paidElsewhere(account, line, "By bank", paymentRoute(rights, { outcome: "conflict" }).send), { ok: false, trouble: "changed", fields: {} });
  assert.deepEqual(await paidElsewhere(account, line, "By bank", paymentRoute(["staff.money.read"]).send), { ok: false, trouble: "denied", fields: {} });
  const chief = paymentRoute(rights);
  for (const how of [undefined, "", "   ", 7, "x".repeat(301)]) {
    const refused = await ask("/api/staff/money/payments", account, { action: "elsewhere", key: "return:r-1:0", how }, chief.send);
    assert.ok(!refused.ok && refused.trouble === "invalid" && "how" in refused.fields, String(how));
  }
  assert.deepEqual(chief.asked, [], "nothing without how it went back");
});

test("the payments are read and solved only with the right for it, and nothing half named reaches the database", async () => {
  const address = "/api/staff/money/payments", reader = paymentRoute(["staff.money.read"], { outcome: "ok", troubles }), stranger = paymentRoute(["staff.support.read"]);
  assert.deepEqual(await ask(address, account, undefined, reader.send), { ok: true, value: { troubles } });
  assert.deepEqual(reader.asked.splice(0), [["money_payment_troubles"]]);
  for (const answer of [await solvePayment(account, troubles[0]!, reader.send), await solvePayment(account, troubles[3]!, reader.send), await ask(address, account, undefined, stranger.send)])
    assert.deepEqual(answer, { ok: false, trouble: "denied", fields: {} });
  const chief = paymentRoute(rights);
  for (const body of [{}, { action: "close", key: "k" }, { action: "again" }, { action: "again", key: "" }, { action: "again", key: "k".repeat(301) }, { action: "again", key: "k", eventId: "e-1" },
    { action: "return", provider: "test" }, { action: "return", provider: "test", eventId: 7 }, { action: "return", provider: "test", eventId: "e-1", amountMinor: 1 }]) {
    const refused = await ask(address, account, body, chief.send);
    assert.ok(!refused.ok && refused.trouble === "invalid", JSON.stringify(body));
  }
  assert.deepEqual([reader.asked, stranger.asked, chief.asked], [[], [], []]);
});

test("an amount stands in the currency the company named, with the decimals of that currency", () => {
  assert.deepEqual([["SAR", 1250], ["USD", 1250], ["KWD", 1250], ["JPY", 1250], ["USD", 123456789]].map(([currency, minor]) => amountIn(minor as number, currency as string)),
    ["12.50 SAR", "12.50 USD", "1.250 KWD", "1,250 JPY", "1,234,567.89 USD"]);
  const [line] = linesOf(list("en", [trouble("other_amount", { eventId: "e-1", currency: "USD" })]));
  assert.ok(line!.includes("<bdi>12.50 USD</bdi>") && !line!.includes("SAR"));
});

test("the list says that it is cut when one problem alone has as many lines as the server gives", () => {
  const many = (problem: string, count: number) => Array.from({ length: count }, (_, n) => trouble(problem, { eventId: "e-" + n, orderId: "o-" + n }));
  assert.deepEqual([troublesCut([...many("other_amount", 99), ...many("only_at_company", 99)]), troublesCut([...many("other_amount", 2), ...many("only_at_company", 100)])], [false, true]);
});

test("money is closed by its own number and by the state the page showed", async () => {
  const { calls, send } = server(done(null));
  await closeWithdrawal(account, { id: "w-1", revision: "2", state: "in_transfer" } as Withdrawal, "paid", send);
  await returnLate(account, { orderId: "order-1", revision: "5", state: "to_return" } as LatePayment, send);
  assert.deepEqual(calls.map(call => [call.address, call.body]), [["/api/staff/money", { id: "w-1", revision: "2", state: "paid" }], ["/api/staff/money/late", { orderId: "order-1", revision: "5" }]]);
});

test("more products follow only when the server has one more, and a short page asks nothing further", async () => {
  const rows = (count: number, from = 0) => done({ isOn: true, products: Array.from({ length: count }, (_, i) => ({ id: "p/" + (from + i) })) });
  const next = async (...answers: Reply[]) => {
    const { calls, send } = server(...answers), answer = await nextListings(account, { id: "p/first" } as Listing, send);
    return [answer.ok ? [answer.value.products.length, answer.value.more] : answer.trouble, calls.map(call => given(call.address, "after"))];
  };
  assert.equal(listingsAtOnce, 50);
  assert.deepEqual(await next(rows(50), rows(1, 50)), [[50, true], ["p/first", "p/49"]]);
  assert.deepEqual(await next(rows(50), rows(0)), [[50, false], ["p/first", "p/49"]]);
  assert.deepEqual(await next(rows(49)), [[49, false], ["p/first"]]);
  assert.deepEqual(await next(rows(0)), [[0, false], ["p/first"]]);
  assert.deepEqual(await next("broken"), ["unavailable", ["p/first"]]);
});

test("an account number is told from an email address and a name", () => {
  assert.deepEqual(["account-one", "7f3a-01", "a"].map(isAccountNumber), [true, true, true]);
  for (const wrong of ["", "team@example.com", "Account", "account--one", "-account", "account one", "a".repeat(129)]) assert.equal(isAccountNumber(wrong), false, wrong);
});

test("a name stands in the reader's language, or in the one there is, and the other one only when it differs", () => {
  const both = { nameAr: "كوب", nameEn: "Cup" }, one = { nameAr: null, nameEn: "Cup" }, same = { nameAr: "Souqak", nameEn: "Souqak" };
  assert.deepEqual([nameIn(both, "ar"), nameIn(both, "en"), nameIn(one, "ar"), nameIn({ nameAr: null, nameEn: null }, "ar")], ["كوب", "Cup", "Cup", ""]);
  assert.deepEqual([otherName(both, "ar"), otherName(both, "en"), otherName(one, "ar"), otherName(one, "en"), otherName(same, "en")], ["Cup", "كوب", null, null, null]);
});

// ---------------------------------------------------------------- Souqak's content

const words = { titleAr: "عنوان", titleEn: "Title", updatedAt: "2026-12-20T08:00:00.000Z", revision: "3", published: true };
const banner: ContentRow = { ...words, id: "c-1", position: 4, slot: "hero", eyebrowAr: "جديد", eyebrowEn: "New", textAr: null, textEn: null, buttonAr: "تسوق", buttonEn: "Shop", pictureFileId: "f-1",
  targetKind: "category", targetId: "home", products: ["cup-1", "cup-2"], startsAt: "2026-12-31T21:30:15.123Z", endsAt: "2027-01-31T20:59:59.000Z", contact: null };
const topic: ContentRow = { ...words, id: "t-1", position: 0, icon: "truck", textAr: "نص", textEn: "Text" };
const article: ContentRow = { ...words, id: "a-1", position: 1000, topicId: "t-1", bodyAr: "سطر\nوسطر", bodyEn: "A line\nand a line" };
const title = { ar: "عنوان", en: "Title" };
const bannerSent = { position: 4, title, slot: "hero", eyebrow: { ar: "جديد", en: "New" }, text: null, button: { ar: "تسوق", en: "Shop" }, pictureFileId: "f-1", targetKind: "category", targetId: "home",
  products: ["cup-1", "cup-2"], startsAt: "2026-12-31T21:30:15.123Z", endsAt: "2027-01-31T20:59:59.000Z", contact: null };
const typed = (change: Partial<Record<FormKey, string>>, row: ContentRow | null = banner) => toSend("home", { ...formOf("home", row), ...change }, row);

test("a form that nobody changed sends what was saved, with the seconds of its times", () => {
  assert.deepEqual(toSend("home", formOf("home", banner), banner), bannerSent);
  assert.deepEqual(toSend("topics", formOf("topics", topic), topic), { position: 0, title, icon: "truck", text: { ar: "نص", en: "Text" } });
  assert.deepEqual(toSend("articles", formOf("articles", article), article), { position: 1000, title, topicId: "t-1", body: { ar: "سطر\nوسطر", en: "A line\nand a line" } });
});

test("a day and a time are those of Riyadh, also over midnight and the new year", () => {
  assert.equal(toClock("2026-12-31T21:30:15.123Z"), "2027-01-01T00:30");
  assert.deepEqual([typed({ startsAt: "2027-01-02T09:00" }).startsAt, typed({ startsAt: "" }).startsAt], ["2027-01-02T09:00:00+03:00", null]);
  assert.equal(typed({ endsAt: "2027-01-02T09:00" }, null).endsAt, "2027-01-02T09:00:00+03:00");
});

test("words in one language only are sent, so that the server names the missing ones, and none at all are left out", () => {
  assert.deepEqual([typed({ textAr: "نص" }).text, typed({ buttonAr: " ", buttonEn: "" }).button], [{ ar: "نص", en: "" }, null]);
  assert.deepEqual(typed({ titleAr: "", titleEn: "" }).title, { ar: "", en: "" });
});

test("a place that is no number is sent as it was typed", () => {
  assert.deepEqual([" 7 ", "0", "x", "-1", "1.5", " "].map(position => typed({ position }).position), [7, 0, "x", "-1", "1.5", null]);
});

test("products are parted by lines, spaces and both kinds of comma", () => {
  assert.deepEqual(typed({ products: " cup-1\ncup-2, cup-3،cup-4 \n\n" }).products, ["cup-1", "cup-2", "cup-3", "cup-4"]);
  assert.deepEqual(typed({ products: " \n" }).products, []);
});

test("a new form begins empty at the first place, and only typing makes it another one", () => {
  const form = formOf("home", null), contact = formOf("contacts", null);
  assert.deepEqual(Object.entries(form).filter(([, value]) => value), [["position", "0"]]);
  assert.deepEqual([contact.slot, contact.position], ["help-email", "0"]);
  assert.deepEqual([sameForm(form, formOf("home", null)), sameForm(form, { ...form, bodyEn: "x" })], [true, false]);
});

test("the home page and the contact lines share the places of the server without a gap", () => {
  assert.deepEqual([...slotsOf("home"), ...slotsOf("contacts")], Object.keys(slotWords));
  assert.deepEqual(slotsOf("contacts"), ["help-email", "help-phone"]);
});

test("a new row keeps its key when it is sent again, and each kind goes to its own address under its own name", async () => {
  const { calls, send } = server("broken", done(topic)), form = formOf("topics", topic);
  assert.equal((await addContent(account, "topics", "key-1", form, send)).ok, false);
  assert.equal((await addContent(account, "topics", "key-1", form, send)).ok, true);
  assert.deepEqual(calls[0], calls[1]);
  assert.deepEqual(calls[0]!.body, { key: "key-1", topic: toSend("topics", form, null) });
  for (const part of contentParts) {
    const { calls, send } = server(done(null)), [kind, route] = kindOf[part];
    await editContent(account, part, { ...words, id: "row 1", position: 0 }, formOf(part, null), send);
    await stepContent(account, part, { ...words, id: "row 1", position: 0 }, "delete", send);
    assert.deepEqual(calls.map(call => call.address), Array(2).fill(`/api/staff/content/${route}/row%201`));
    assert.deepEqual(bodies(calls), [{ action: "edit", revision: "3", [kind]: toSend(part, formOf(part, null), null) }, { action: "delete", revision: "3" }]);
  }
});

test("visitors see an item from its start until its end, and only when it is published", () => {
  const now = "2026-12-25T12:00:00.000Z", before = "2026-12-25T11:59:59.000Z", after = "2026-12-25T12:00:01.000Z";
  const seen = (published: boolean, startsAt: string | null, endsAt: string | null) => visible({ published, startsAt, endsAt }, now);
  assert.deepEqual([seen(false, before, after), seen(true, after, null), seen(true, null, before), seen(true, before, after), seen(true, null, null)], ["hidden", "later", "over", "shown", "shown"]);
  assert.deepEqual([seen(true, now, null), seen(true, null, now)], ["shown", "over"]);
});

test("a contact that nobody could use is stopped before it is sent", () => {
  const wrong = (slot: string, contact: string, part: "home" | "contacts" = "contacts") => contactWrong(part, { ...formOf(part, null), slot, contact });
  assert.deepEqual([wrong("help-email", "help@example.com"), wrong("help-email", "help@"), wrong("help-email", "+966 50 000 0000")], [false, true, true]);
  assert.deepEqual([wrong("help-phone", "+966 50 000 0000"), wrong("help-phone", "call us"), wrong("help-phone", "help@example.com")], [false, true, true]);
  assert.deepEqual([wrong("help-email", " "), wrong("hero", "call us", "home")], [false, false]);
});

test("the server's answer stands at the field it is about", () => {
  assert.deepEqual((["titleAr", "bodyEn", "position", "topicId", "startsAt"] as const).map(serverName), ["title.ar", "body.en", "position", "topicId", "startsAt"]);
  const at = (name: string, code: string, key: FormKey) => fieldTrouble({ [name]: code }, key, "en");
  assert.deepEqual([at("title.ar", "required", "titleAr"), at("title.ar", "required", "titleEn")], ["This field is needed.", null]);
  assert.equal(at("text.en", "required", "textEn"), "Write it in both languages, or leave both empty.");
  assert.equal(at("targetId", "required", "targetId"), "Write where it leads, or choose “Leads nowhere”.");
  assert.equal(at("endsAt", "invalid", "endsAt"), "The end has to come after the start.");
  assert.equal(at("startsAt", "half", "startsAt"), "Write the whole day and time, or leave the field empty.");
  assert.equal(at("products.3", "invalid", "products"), "Number 4 is not a name from a product's address.");
  assert.equal(at("products", "invalid", "products"), "Check the names of the products.");
  assert.equal(at("products", "too_many", "products"), "There are too many.");
  assert.equal(fieldTrouble({ "title.ar": "too_long" }, "titleAr", "ar"), "هذا النص أطول من المسموح.");
});

test("a picture of another kind or above the limit is stopped, and the limit is named as it is", () => {
  const limits = { mediaTypes: ["image/jpeg", "image/png", "image/gif"], maxBytes: 3_250_585 };
  assert.equal(pictureMisfit({ type: "image/png", size: limits.maxBytes }, limits, "en"), null);
  assert.equal(pictureMisfit({ type: "image/png", size: limits.maxBytes + 1 }, limits, "en"), "This picture is larger than 3.1 MB.");
  assert.equal(pictureMisfit({ type: "image/webp", size: 10 }, limits, "en"), "Choose a JPEG, PNG or GIF picture.");
});

test("a picture keeps its name and its key, and nobody claims it failed when no answer came", async () => {
  const { calls, send } = server("broken"), file = new File(["picture"], "صورة 1.png", { type: "image/png" });
  assert.deepEqual(await uploadPicture(account, file, "key-1", send), { ok: false, trouble: "unconfirmed", fields: {} });
  assert.deepEqual(calls, [{ address: "/api/files/mine/content-picture", method: "POST", body: file,
    headers: { "Content-Type": "image/png", "X-File-Name": encodeURIComponent("صورة 1.png"), "X-Upload-Key": "key-1", "X-Souqak-Account": account } }]);
});
