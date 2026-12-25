// The investor's own details: what is sent, and what the page knows after a lost answer or a change elsewhere. The real route answers with
// its real rules; only the database is played. And which notices each side sees.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { noticeCards } from "../lib/business-settings.ts";
import { savePerson } from "../lib/investor-settings.ts";
import { profileChanges, profileDraft, rebaseDraft, type ProfileDraft } from "../lib/my-account.ts";
import { createProfile, type Profile } from "../lib/server/profile.ts";
import type { NoticeKind } from "../lib/settings.ts";

const origin = "https://souqak.invalid", account = "person-1";
const first: Profile = { revision: "4", fullName: "Invented Investor", country: "SA", language: "en", birthDate: "1990-01-02", phone: null, email: "investor@souqak.invalid", interests: null, since: null };

/** One account. `cut`: what is lost of the next requests, the whole request ("before") or only its answer ("after"). */
function person({ signedIn = true } = {}) {
  let row = { ...first };
  const sent: { method: string; body: { revision: string; profile: Partial<Profile> } | null }[] = [], cut: ("before" | "after" | "")[] = [];
  const elsewhere = (change: Partial<Profile>) => { row = { ...row, ...change, revision: String(Number(row.revision) + 1) }; };
  const query = async (text: string, values: readonly unknown[] = []) => {
    if (text.includes("change_profile")) {
      if (String(values[0]) !== row.revision) return { rows: [{ answer: { outcome: "stale" } }], rowCount: 1 };
      elsewhere(JSON.parse(String(values[1])));
    } else assert.ok(text.includes("read_profile"), text);
    return { rows: [{ answer: { outcome: "ok", profile: { ...row } } }], rowCount: 1 };
  };
  const route = createProfile(() => signedIn ? { accountId: account, query } as never : null, origin);
  async function send(address: string, init: RequestInit = {}) {
    const method = init.method ?? "GET", lost = cut.shift();
    sent.push({ method, body: init.body ? JSON.parse(String(init.body)) : null });
    if (lost === "before") throw new TypeError("offline");
    const answer = await route(new Request(origin + address, { ...init, headers: { ...init.headers as Record<string, string>, host: new URL(origin).host, origin } }));
    if (lost === "after") throw new TypeError("offline");
    return answer;
  }
  return { send, sent, cut, elsewhere, saved: () => row };
}
const changes = (draft: Partial<ProfileDraft>, seen = first) => {
  const checked = profileChanges(seen, { ...profileDraft(seen), ...draft });
  assert.ok("changes" in checked, JSON.stringify(checked));
  return checked.changes;
};
const move = { country: "AE", year: "1991" }, moved = { country: "AE", birthDate: "1991-01-02" };

test("only what was changed is sent, and nothing at all without a change", async () => {
  const one = person();
  assert.deepEqual(await savePerson(account, first, changes({}), one.send), { now: first, trouble: null, read: true });
  assert.equal(one.sent.length, 0);
  const kept = await savePerson(account, first, changes(move), one.send);
  assert.deepEqual(kept, { now: { ...first, ...moved, revision: "5" }, trouble: null, read: true });
  assert.deepEqual(one.sent, [{ method: "POST", body: { revision: "4", profile: moved } }]);
});

test("a lost answer is read again: saved, not saved, or unknown", async () => {
  const run = async (...cut: ("before" | "after" | "")[]) => {
    const one = person();
    one.cut.push(...cut);
    const { now, trouble, read } = await savePerson(account, first, changes(move), one.send);
    return [now.country, trouble?.problem, read, one.sent.map(({ method }) => method).join(" ")];
  };
  assert.deepEqual(await run("after"), ["AE", undefined, true, "POST GET"]);
  assert.deepEqual(await run("before"), ["SA", "unconfirmed", true, "POST GET"]);
  assert.deepEqual(await run("after", "before"), ["SA", "unconfirmed", false, "POST GET"]);
});

test("a change elsewhere is shown, what was typed stays, and the same button saves it", async () => {
  const one = person(), typed = { ...profileDraft(first), fullName: "Invented Name" };
  one.elsewhere({ country: "KW" });
  const kept = await savePerson(account, first, changes(typed), one.send);
  assert.deepEqual([kept.trouble?.problem, kept.now.country, kept.read], ["stale", "KW", true]);
  const again = rebaseDraft(first, typed, kept.now);
  assert.deepEqual([again.fullName, again.country], ["Invented Name", "KW"]);
  assert.equal((await savePerson(account, kept.now, changes(again, kept.now), one.send)).trouble, null);
  assert.deepEqual([one.saved().fullName, one.saved().country], ["Invented Name", "KW"]);
});

test("a clear refusal is not asked again, and names the box", async () => {
  const out = person({ signedIn: false }), long = person();
  assert.deepEqual([(await savePerson(account, first, changes(move), out.send)).trouble?.problem, out.sent.length], ["signed_out", 1]);
  const kept = await savePerson(account, first, { fullName: "x".repeat(201) }, long.send);
  assert.deepEqual([kept.trouble?.problem, kept.trouble?.fields, kept.now, long.sent.length], ["invalid", { fullName: "too_long" }, first, 1]);
});

/** Every kind that the migrations write, as ('supplier.order.new', 'orders', ...: the server sends the second one as `topic`. */
const folder = new URL("../db/migrations/", import.meta.url);
const written = readdirSync(folder).flatMap(name => [...readFileSync(new URL(name, folder), "utf8").matchAll(/\('((vendor|supplier|factory|investor)\.[a-z_.]+)',\s*'([a-z]+)',\s*'[a-z]+',\s*(?:true|false)/g)])
  .map(([, kind, area, topic]) => ({ kind, area, topic }) as NoticeKind);

test("each side sees all of its own notices and nobody else's, every one under a named card", () => {
  for (const side of ["supplier", "factory", "investor"] as const) {
    const cards = noticeCards(side, written), own = written.filter(({ area }) => area === side).map(({ kind }) => kind);
    assert.ok(own.length >= 6, side);
    assert.deepEqual(cards.flatMap(({ rows }) => rows.map(({ kind }) => kind)).sort(), own.sort());
    assert.ok(cards.every(({ topic, rows }) => topic !== "others" && rows.every(row => row.topic === topic)), side);
  }
  assert.deepEqual(noticeCards("investor", written).map(({ topic }) => topic), ["stores", "messages", "reports"]);
});

test("a topic that is new on the server is not lost", () => {
  const kinds = [{ kind: "factory.tax.due", area: "factory", topic: "tax" }, { kind: "factoryx.order.new", area: "factoryx", topic: "orders" }] as NoticeKind[];
  assert.deepEqual(noticeCards("factory", kinds), [{ topic: "others", rows: [kinds[0]] }]);
});
