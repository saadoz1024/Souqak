import assert from "node:assert/strict";
import { test } from "node:test";
import { areas, levelOf, readPhone, readTeamAddress, saveTeam, showPhone, teamAddress, withLevel } from "../lib/vendor-team.ts";

test("a mobile number is read as people write it", () => {
  for (const typed of ["0512345678", "+966 51 234 5678", "00966512345678", "٠٥١٢٣٤٥٦٧٨"]) assert.equal(readPhone(typed), "+966512345678");
  for (const typed of ["512345678", "0412345678", "05123456789", "abc"]) assert.equal(readPhone(typed), null);
  assert.equal(showPhone("+966512345678"), "0512345678");
});

test("the address keeps what the list knows and starts again at page 1", () => {
  const now = readTeamAddress(new URLSearchParams("role=orders&status=gone&page=3&size=7&search= a "));
  assert.deepEqual(now, { view: "", search: "a", role: "orders", status: "", page: "3", size: "6" });
  assert.equal(teamAddress("s", now, { status: "active" }), "/vendor/staff?store=s&search=a&role=orders&status=active");
});

test("changing one group leaves every other name alone", () => {
  const [products, orders] = areas, before = ["vendor.order.read", "vendor.unknown.name"];
  const after = withLevel(products!, before, "change");
  assert.equal(levelOf(products!, after), "change");
  assert.equal(levelOf(orders!, after), "see");
  assert.deepEqual(withLevel(products!, after, "none"), before);
});

test("only our own answer counts as saved", async () => {
  const change = { action: "stop", revision: "1" } as const;
  const send = (status: number, body: unknown) => async () => Response.json(body, { status });
  assert.deepEqual(await saveTeam("a", "s", change, "p", send(200, { result: { person: null } })), { person: null });
  assert.deepEqual(await saveTeam("a", "s", change, "p", send(200, "hotel")), { refusal: "unconfirmed" });
  assert.deepEqual(await saveTeam("a", "s", change, "p", send(409, { error: "stale" })), { refusal: "stale" });
  assert.deepEqual(await saveTeam("a", "s", change, "p", send(502, null)), { refusal: "unconfirmed" });
  assert.deepEqual(await saveTeam("a", "s", change, "p", async () => { throw Error(); }), { refusal: "unconfirmed" });
});
