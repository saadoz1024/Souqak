// What the supplier reads after a step that went wrong (S011), in the open order and in the list. The mounted journey is in tools/checks/supplier-order-actions.mjs.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Locale } from "../lib/catalog.ts";
import { lateWords, refusalWords, takeStep, type Attempt, type Refusal } from "../lib/supplier-order-actions.ts";

const id = "so-2026-00001", number = "#SO-2026-00001", now = { id, stage: "cancelled", revision: "9" };
const attempt: Attempt = { action: "accept", key: "k", revision: "4" };
const answer = (body: unknown, status = 200) => async () => Response.json(body, { status });
const lost = async (): Promise<Response> => { throw new TypeError("network"); };
/** Takes a step against a server that answers so. The person closes the order while the request of the kind `during` is on its way. */
async function take(post: () => Promise<Response>, get: () => Promise<Response>, { during = "", lang = "en" as Locale } = {}) {
  let open = true;
  return takeStep("me", "sup-one", { id, number }, attempt, lang, () => open, async (_, { method = "GET" }) => {
    if (method === during) open = false;
    return (method === "POST" ? post : get)();
  });
}

test("only what was read just now is called how the order stands now", async () => {
  for (const code of ["stale", "state"] as const) {
    const refused = answer({ error: code }, 409);
    assert.deepEqual(await take(refused, answer({ result: now })), { order: now, refusal: code, late: "" });
    for (const unread of [lost, answer({ error: "unavailable" }, 503), answer({ result: { ...now, id: "so-2026-00002" } })])
      assert.deepEqual(await take(refused, unread), { order: null, refusal: "changed", late: "" }, code);
  }
  assert.doesNotMatch(refusalWords("changed", "ar"), /هذه حالته الآن/);
  assert.doesNotMatch(refusalWords("changed", "en"), /how it stands now/);
  assert.match(refusalWords("changed", "ar"), /أغلقه ثم افتحه مرة أخرى/);
  assert.match(refusalWords("changed", "en"), /Close it, then open it again/);
});
test("a step that was done, and a refusal without a change, read nothing more", async () => {
  let reads = 0;
  const never = async () => { reads++; return Response.json({ result: now }); };
  assert.deepEqual(await take(answer({ result: now }), never), { order: now, refusal: null, late: "" });
  assert.deepEqual(await take(answer({ error: "denied" }, 403), never), { order: null, refusal: "denied", late: "" });
  assert.deepEqual(await take(lost, never), { order: null, refusal: "unconfirmed", late: "" });
  assert.equal(reads, 0);
});
test("a no or a lost answer reaches the list when the order was closed meanwhile", async () => {
  const stale = answer({ error: "stale" }, 409), read = answer({ result: now });
  const changed = `Order \u2068${number}\u2069: The order changed before you saved. Open it to see how it stands now.`;
  assert.deepEqual(await take(stale, read, { during: "POST" }), { order: now, refusal: "stale", late: changed });
  assert.equal((await take(stale, read, { during: "GET" })).late, changed, "closed while the order was read again");
  assert.equal((await take(stale, lost, { during: "GET" })).late, changed, "and it could not be read");
  assert.equal((await take(lost, lost, { during: "POST" })).late, `Order \u2068${number}\u2069: The connection broke, so the change may have been saved. Open it to see how it stands now.`);
  assert.equal((await take(answer({ error: "denied" }, 403), lost, { during: "POST", lang: "ar" })).late, `الطلب \u2068${number}\u2069: ${refusalWords("denied", "ar")}`);
  assert.equal((await take(read, lost, { during: "POST" })).late, "", "what was done shows in its row");
});
test("every refusal has its words in both languages, for the open order and for the list", () => {
  const refusals: Refusal[] = ["denied", "missing", "stale", "state", "changed", "invalid", "unconfirmed", "signed_out", "other_account", "failed"];
  for (const refusal of refusals) {
    const late = [lateWords(number, refusal, "ar"), lateWords(number, refusal, "en")];
    // Isolated, as <bdi> does it: otherwise the # stands on the wrong side of the number in Arabic.
    assert.ok(late[0]!.startsWith(`الطلب \u2068${number}\u2069: `) && late[1]!.startsWith(`Order \u2068${number}\u2069: `), "the list names the order");
    assert.doesNotMatch(late.join(), /هذه حالته الآن|This is how it stands|أغلقه|Close it/, "the order is closed already");
    assert.match(refusalWords(refusal, "ar"), /[\u0600-\u06FF].*\.$/su, refusal);
    assert.match(refusalWords(refusal, "en"), /^[A-Z][^\u0600-\u06FF]*\.$/su, refusal);
  }
});
