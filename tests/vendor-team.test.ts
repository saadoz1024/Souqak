import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { teamRoute } from "../lib/server/vendor-team.ts";
import { areas, differences, givable, keyFor, levelOf, levelsFor, mergeRights, readPerson, readPhone, readTeamAddress, saveTeam, showPhone, teamAddress, teamRefusalWords, withdraw, withLevel, type TeamPerson } from "../lib/vendor-team.ts";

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
  const after = withLevel(products!, before, "change", []);
  assert.equal(levelOf(products!, after), "change");
  assert.equal(levelOf(orders!, after), "see");
  assert.deepEqual(withLevel(products!, after, "none", []), before);
});

test("only our own answer counts as saved", async () => {
  const change = { action: "stop", revision: "1" } as const;
  const send = (status: number, body: unknown) => async () => Response.json(body, { status });
  assert.deepEqual(await saveTeam("a", "s", change, "p", send(200, { result: { person: null } })), { person: null });
  assert.deepEqual(await saveTeam("a", "s", change, "p", send(200, "hotel")), { refusal: "unconfirmed" });
  assert.deepEqual(await saveTeam("a", "s", change, "p", send(409, { error: "stale" })), { refusal: "stale" });
  assert.deepEqual(await saveTeam("a", "s", change, "p", send(409, { error: "reused" })), { refusal: "reused" });
  assert.deepEqual(await saveTeam("a", "s", change, "p", send(400, { error: "invalid", fields: { name: "required" } })), { refusal: "invalid", fields: { name: "required" } });
  assert.deepEqual(await saveTeam("a", "s", change, "p", send(502, null)), { refusal: "unconfirmed" });
  assert.deepEqual(await saveTeam("a", "s", change, "p", async () => { throw Error(); }), { refusal: "unconfirmed" });
});

const person: TeamPerson = { id: "p", name: "Sara", email: null, phone: "+966512345678", role: "orders", permissions: ["vendor.order.read", "vendor.report.read"],
  custom: true, status: "active", lastSignInAt: null, owner: false, me: false, revision: "1" };

test("the same words keep the key of a new person, any other word makes a new one", () => {
  const sara = { name: "Sara", email: "sara@example.test", role: "orders", status: "active" } as const, first = keyFor(null, sara);
  assert.equal(keyFor(first, { ...sara }).key, first.key);
  for (const change of [{ name: "Omar" }, { email: "omar@example.test" }, { role: "support" }, { status: "inactive" }, { phone: "+966512345678" }] as const)
    assert.notEqual(keyFor(first, { ...sara, ...change }).key, first.key, JSON.stringify(change));
});

test("a person is found on any page of the list, and unknown is not the same as gone", async () => {
  const asked: string[] = [];
  const send = async (address: string) => { asked.push(address); return Response.json({ result: { total: 51, size: 50, people: address.endsWith("page=2") ? [person] : [] } }); };
  assert.deepEqual(await readPerson("a", "s", "p", send), person);
  assert.deepEqual(asked, ["/api/vendor/team/s?size=50&page=1", "/api/vendor/team/s?size=50&page=2"]);
  assert.equal(await readPerson("a", "s", "other", send), null);
  assert.equal(await readPerson("a", "s", "p", async () => { throw Error(); }), "unknown");
  assert.equal(await readPerson("a", "s", "p", async () => Response.json({ error: "denied" }, { status: 403 })), "unknown");
});

test("after somebody else's change: what is different, and what was chosen here stays", () => {
  const now: TeamPerson = { ...person, phone: null, status: "inactive", permissions: ["vendor.order.read", "vendor.customer.read"] };
  assert.deepEqual(differences(person, now, "en"), ["Phone: None", "Status: Not active", "Customers: Can see", "Reports: Hidden"]);
  assert.deepEqual(differences(person, person, "ar"), []);
  // Chosen here: the wallet. Meanwhile somebody opened the customers and took the reports away.
  assert.deepEqual(mergeRights(person.permissions, [...person.permissions, "vendor.money.read"], now.permissions, []).sort(),
    ["vendor.customer.read", "vendor.money.read", "vendor.order.read"]);
});

test("a right of the owner alone is offered to nobody, and saving does not keep it", () => {
  const money = areas.find(({ key }) => key === "money")!, orders = areas.find(({ key }) => key === "orders")!, closed = [withdraw];
  assert.deepEqual(levelsFor(money, closed), ["none", "see"]);
  assert.deepEqual(levelsFor(orders, closed), ["none", "see", "change"]);
  assert.deepEqual(givable(["vendor.money.read", withdraw], closed), ["vendor.money.read"]);
  // Only a part of a group is closed: the rest can still be given, without that part.
  assert.deepEqual(levelsFor(orders, ["vendor.order.ship"]), ["none", "see", "change"]);
  assert.ok(!withLevel(orders, [], "change", ["vendor.order.ship"]).includes("vendor.order.ship"));
  assert.ok(!mergeRights([], ["vendor.order.read", "vendor.order.accept"], [], ["vendor.order.ship"]).includes("vendor.order.ship"));
});

test("the list of the database decides, so taking money out can be opened again without a new page", () => {
  const money = areas.find(({ key }) => key === "money")!;
  assert.deepEqual(levelsFor(money, []), ["none", "see", "change"]);
  assert.deepEqual(withLevel(money, [], "change", []), ["vendor.money.read", withdraw]);
});

test("a refusal for a right of the owner alone says so, instead of pointing at a field that nobody sees", async () => {
  for (const field of ["permissions", "role"])
    assert.deepEqual(await saveTeam("a", "s", { action: "start", revision: "1" }, "p", async () => Response.json({ error: "invalid", fields: { [field]: "owner_only" } }, { status: 400 })), { refusal: "owner_only" });
  assert.match(teamRefusalWords("owner_only", "en"), /Open their permissions/);
});

test("nothing invented is in the app", async () => {
  const root = new URL("../", import.meta.url);
  const inside = async (folder: string) => (await readdir(new URL(folder, root), { recursive: true })).map(name => folder + name.replaceAll("\\", "/"));
  // Everything that the app is built from: its folders and the settings files beside them.
  const own = [...(await Promise.all(["app/", "components/", "lib/"].map(inside))).flat(), ...await readdir(root)].filter(name => /\.[cm]?[jt]sx?$/.test(name));
  assert.ok(own.includes("lib/server/vendor-team.ts") && own.includes("next.config.ts"));
  const wrong: string[] = [];
  await Promise.all(own.map(async name => {
    // No path from the app into the tests or the tools, so no invented person of any kind is in its bundle.
    if (/(?:from|import|require)\s*\(?\s*["'][^"'\n]*\/(?:tests|tools)\//.test(await readFile(new URL(name, root), "utf8"))) wrong.push(name);
  }));
  assert.deepEqual(wrong, []);
  const { scripts } = JSON.parse(await readFile(new URL("package.json", root), "utf8")) as { scripts: Record<string, string> };
  for (const name of ["dev", "prebuild", "build", "start"]) assert.doesNotMatch(scripts[name]!, /app-local/);
});

test("without a database the routes answer 404", async () => {
  for (const [method, person] of [["GET", undefined], ["POST", undefined], ["POST", "someone"]] as const)
    assert.equal((await teamRoute(new Request("http://127.0.0.1/api/vendor/team/test-one", { method }), "test-one", person)).status, 404);
});
