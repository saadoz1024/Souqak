// The form of the manufacturing draft: what may be saved, and that a save erases nothing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { changeManufacturing, type SupplierRequest } from "../lib/server/manufacturing.ts";
import { createDraftAccess } from "../lib/server/manufacturing-draft-page.ts";
import type { Business, Member } from "../lib/server/request.ts";
import { askAccess, checkDraft, draftInput, errorWords, formOf, holds, labelFields, readQuantity, saveDraft, stepOf, unsettled, type DraftForm } from "../lib/supplier-manufacturing-draft.ts";

const id = "11111111-1111-4111-8111-111111111111", key = "22222222-2222-4222-8222-222222222222";
const file = (n: number) => `f-${String(n).padStart(8, "0")}-1111-4111-8111-111111111111`;
const day = { today: "2026-12-29", savedWish: null };
const label = (ar: string, en: string) => ({ ar, en });
/** Every field filled in, also those that no step shows. */
const full: SupplierRequest = {
  id, number: "1001", status: "draft", revision: "3", createdAt: "2026-12-29T10:00:00.000Z", sentAt: null, offers: [], timeline: [],
  factories: [{ id: "maker-a", available: true }, { id: "maker-b", available: false }],
  specification: {
    category: label("ملابس", "Clothing"), productType: label("هودي", "Hoodie"), sku: "HD-1", quantity: 500, color: label("كحلي", "Navy"), sizes: "S, M, XL",
    print: label("تطريز", "Embroidery"), fabric: label("قطن ثقيل", "Heavy cotton"), notes: "سطر\nLine two", speed: "fast", packaging: "custom",
    requirements: "صناديق\nBoxes", wishedOn: "2027-03-01", picture: file(1), files: [file(2)],
  },
};
const { files: _, ...kept } = full.specification;
const whole = { factories: ["maker-a", "maker-b"], ...kept };
const input = draftInput(formOf(full), full)!;
const empty = formOf(null);

test("a save names every field of the draft again, whatever was changed", async () => {
  assert.deepEqual(input, whole);
  const change: Partial<DraftForm> = { quantity: "٧٥٠" };
  assert.deepEqual(draftInput({ ...formOf(full), ...change }, full), { ...input, quantity: 750 });
  assert.ok(holds(full, input));
  assert.ok(!holds({ ...full, specification: { ...full.specification, notes: "someone else" } }, input));
  // The server's own check takes it as it is.
  const calls: unknown[][] = [];
  const actor: Member = { accountId: "user-a", merchantId: "shop-a", transaction: async () => assert.fail(),
    memberships: [{ userId: "user-a", merchantId: "shop-a", active: true, permissions: ["supplier.manufacturing.write"] }],
    query: async (_sql, values = []) => { calls.push(values); return { rows: [{ answer: { outcome: "ok", request: full } }], rowCount: 1 }; } };
  assert.ok((await changeManufacturing("supplier", actor, id, { action: "edit", key, revision: "3", ...input })).ok);
  const stored = JSON.parse(calls[0]![5] as string);
  assert.deepEqual(stored, input);
});

test("nothing is saved for somebody who may not see the files", () => {
  assert.equal(draftInput(formOf(full), { ...full, specification: { ...full.specification, picture: null, files: null } }), null);
});

test("an empty draft holds nothing, and starts with the chosen factory", () => {
  assert.deepEqual(checkDraft(empty, day), {});
  const values = Object.values(draftInput(empty, null)!);
  assert.deepEqual([values[0], new Set(values.slice(1))], [[], new Set([null])]);
  assert.deepEqual(formOf(null, { id: "maker-a", name: label("أ", "A"), city: label("ب", "B"), leadDays: 1, minimumUnits: 1 }).factories, ["maker-a"]);
});

test("a quantity is a whole number from 1 to 10,000,000 in any of the three kinds of digits", () => {
  for (const [typed, count] of [["1", 1], [" 500 ", 500], ["٥٠٠", 500], ["۵۰۰", 500], ["1,000", 1000], ["١٬٠٠٠", 1000], ["10000000", 10_000_000], ["007", 7]] as const)
    assert.equal(readQuantity(typed), count, typed);
  for (const typed of ["0", "٠", "-5", "−5", "+5", "1.5", "١٫٥", "1,50", "1,0000", ",100", "5 00", "1e3", "0x10", "abc", "12a", "½"])
    assert.equal(readQuantity(typed), "invalid", typed);
  for (const typed of ["10000001", "10,000,001", "9".repeat(400)]) assert.equal(readQuantity(typed), "too_high", typed.slice(0, 12));
});

test("each wrong field is named, and the others are not", () => {
  const form: DraftForm = { ...empty, quantity: "0", category: label("ملابس", " "), color: label("", "Navy"), fabric: label("x".repeat(121), "ok"),
    sku: "a".repeat(65), sizes: "a\nb", notes: "bell\u0007", productType: label("هودي", "Hoodie") };
  assert.deepEqual(checkDraft(form, day), { quantity: "invalid", "category.en": "required", "color.ar": "required", "fabric.ar": "too_long", sku: "too_long", sizes: "invalid", notes: "invalid" });
  for (const blank of ["\u200f", " \u200e\u00a0", "\u200b"]) {
    assert.deepEqual(checkDraft({ ...empty, category: label("ملابس", blank), color: label(blank, blank) }, day), { "category.en": "required" });
    assert.equal(draftInput({ ...empty, color: label(blank, blank) }, null)!.color, null, "a mark alone is nothing");
  }
  assert.deepEqual(draftInput({ ...empty, color: label("\u200fكحلي", "Navy") }, null)!.color, label("\u200fكحلي", "Navy"), "beside a name it stays");
  // An emoji is one character, as in the database.
  const faces = (n: number) => "😀".repeat(n), at = (more: number) => ({ ...empty, sku: faces(64 + more), sizes: faces(120 + more), notes: faces(2000 + more), fabric: label(faces(120 + more), "ok") });
  assert.deepEqual(checkDraft(at(0), day), {});
  assert.deepEqual(checkDraft(at(1), day), { sku: "too_long", sizes: "too_long", notes: "too_long", "fabric.ar": "too_long" });
  assert.deepEqual(checkDraft({ ...empty, color: label("\u0007", "") }, day), { "color.ar": "invalid" }, "what cannot be saved is not dropped in silence");
  assert.deepEqual(checkDraft({ ...empty, sku: " " + "a".repeat(64) + " ", notes: "a\r\nb" }, day), {});
  for (const field of [...labelFields.flatMap(name => [`${name}.ar`, `${name}.en`]), "sku", "quantity", "sizes", "notes"]) assert.equal(stepOf(field), "needs");
  assert.deepEqual([stepOf("wishedOn"), stepOf("picture"), stepOf("factories.0")], ["delivery", null, null]);
  assert.notEqual(errorWords("category.en", "required", "ar"), errorWords("category.ar", "required", "ar"));
});

test("unreadable edits cannot clear saved bilingual labels", () => {
  for (const name of labelFields) {
    for (const [changed, errors] of [
      [label("\u200f", "\u200b"), { [`${name}.ar`]: "invalid", [`${name}.en`]: "invalid" }],
      [label("", " \u200e "), { [`${name}.en`]: "invalid" }],
    ] as const) {
      assert.deepEqual(checkDraft({ ...formOf(full), [name]: changed }, day, full), errors);
    }
    const cleared = { ...formOf(full), [name]: label("", " ") };
    assert.deepEqual(checkDraft(cleared, day, full), {});
    assert.equal(draftInput(cleared, full)![name], null);
  }
});

test("an unchanged legacy label survives an unrelated edit", () => {
  const category = label("\u200f", "\u200b");
  const saved = { ...full, specification: { ...full.specification, category } };
  const edited = { ...formOf(saved), quantity: "750" };
  assert.deepEqual(checkDraft(edited, day, saved), {});
  assert.deepEqual(draftInput(edited, saved)!.category, category);
});

const says = (status: number, body?: unknown) => async () => body === undefined ? new Response("<html>", { status }) : Response.json(body, { status });
test("a save says what is known, and nothing more", async () => {
  const attempt = { id, input, key, revision: "3" };
  let sent: { address: string; body: Record<string, unknown> } | undefined;
  const good = await saveDraft("user-a", "shop-a", attempt, async (address, init) => { sent = { address, body: JSON.parse(init.body as string) }; return Response.json({ result: full }); });
  assert.deepEqual(good, { ok: true, request: full });
  assert.deepEqual(sent, { address: `/api/supplier/manufacturing/shop-a/${id}`, body: { action: "edit", revision: "3", key, ...input } });
  await saveDraft("user-a", "shop-a", { id: null, input, key }, async (address, init) => { sent = { address, body: JSON.parse(init.body as string) }; return Response.json({ result: full }, { status: 201 }); });
  assert.deepEqual(sent, { address: "/api/supplier/manufacturing/shop-a", body: { key, ...input } }, "a new draft carries no action");
  const refusal = async (send: () => Promise<Response>) => { const answer = await saveDraft("user-a", "shop-a", attempt, send); return answer.ok ? "ok" : answer.refusal; };
  assert.equal(await refusal(says(200, { result: { ...full, specification: { ...full.specification, quantity: 9 } } })), "stale", "somebody changed it after a repeated click");
  assert.equal(await refusal(says(200, { result: { id, number: "1001", status: "draft", revision: "4" } })), "denied");
  assert.equal(await refusal(says(200)), "unconfirmed");
  assert.equal(await refusal(says(200, { result: null })), "missing", "saved before, and deleted since");
  assert.equal(await refusal(says(502)), "unconfirmed");
  assert.equal(await refusal(async () => { throw new TypeError("offline"); }), "unconfirmed");
  assert.equal(await refusal(says(503, { error: "unavailable" })), "failed");
  for (const error of ["signed_out", "denied", "other_account", "stale", "missing", "status", "reused", "unconfirmed"]) assert.equal(await refusal(says(409, { error })), error);
});

test("after a lost answer, only an answer about that very attempt settles it", () => {
  const all = ["signed_out", "denied", "other_account", "missing", "stale", "status", "invalid", "files_hidden"] as const;
  for (const again of [false, true]) {
    for (const refusal of all) assert.equal(unsettled(refusal, again), null, refusal);
    assert.deepEqual([unsettled("unconfirmed", again), unsettled("reused", again)], ["unconfirmed", "reused"]);
  }
  assert.deepEqual([unsettled("failed", false), unsettled("failed", true)], [null, "unconfirmed"]);
});

test("an open page closes only when the server says why", async () => {
  const asked: string[] = [], note = async (address: string) => { asked.push(address); return new Response(); };
  await askAccess("a", "s", null, note); await askAccess("a", "s", "x&y", note);
  assert.deepEqual(asked, ["/api/supplier/manufacturing/s/access", "/api/supplier/manufacturing/s/access?factory=x%26y"]);
  for (const error of ["signed_out", "denied", "other_account"] as const) assert.equal(await askAccess("a", "s", null, says(403, { error })), error);
  assert.equal(await askAccess("a", "s", "x", says(200, { result: { open: true } })), null);
  // Nobody could say. The last one is the sign-in page of a hotel.
  for (const send of [says(502), says(503, { error: "unavailable" }), says(200, {}), says(200, null), says(200, { result: { open: false } }), async () => { throw new TypeError("offline"); },
    async () => new Response("<html>Welcome</html>")]) assert.equal(await askAccess("a", "s", "x", send), "failed");

  const rights = ["supplier.manufacturing.read", "supplier.manufacturing.write"];
  const ask = async (mine: Partial<Business>[] | null, method = "GET") => (await createDraftAccess(async () => mine as Business[] | null, "http://127.0.0.1:3000")(
    new Request("http://127.0.0.1:3000/x", { method, headers: { host: "127.0.0.1:3000" } }), "shop-a")).status;
  assert.equal(await ask([{ id: "shop-a", active: true, permissions: rights }]), 200);
  assert.equal(await ask(null), 401);
  for (const mine of [[], [{ id: "shop-b", active: true, permissions: rights }], [{ id: "shop-a", active: false, permissions: rights }],
    ...rights.map(right => [{ id: "shop-a", active: true, permissions: [right] }])]) assert.equal(await ask(mine), 403);
  assert.notEqual(await ask([{ id: "shop-a", active: true, permissions: rights }], "POST"), 200);
});
