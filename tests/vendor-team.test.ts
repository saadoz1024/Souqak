import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { teamRoute, teamSource } from "../lib/server/vendor-team.ts";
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

test("the invented team is only in the local runner", async () => {
  const root = new URL("../", import.meta.url);
  const inside = async (folder: string) => (await readdir(new URL(folder, root), { recursive: true })).map(name => folder + name.replaceAll("\\", "/"));
  // Everything that the app is built from: its folders and the settings files beside them.
  const own = [...(await Promise.all(["app/", "components/", "lib/"].map(inside))).flat(), ...await readdir(root)].filter(name => /\.[cm]?[jt]sx?$/.test(name));
  assert.ok(own.includes("lib/server/vendor-team.ts") && own.includes("next.config.ts"));
  const wrong: string[] = [];
  await Promise.all(own.map(async name => {
    const code = await readFile(new URL(name, root), "utf8");
    // No path from the app into the tests or the tools, so no sample of any kind is in its bundle.
    if (/(?:from|import|require)\s*\(?\s*["'][^"'\n]*\/(?:tests|tools)\//.test(code) || /sample-team|sampleTeam/.test(code)) wrong.push(name);
    // Only the door may name the place, and it only reads it.
    if (code.includes("souqakVendorTeam") && (name !== "lib/server/vendor-team.ts" || /souqakVendorTeam\s*(?:=[^=>]|\?\?=|\|\|=)/.test(code))) wrong.push(name);
  }));
  assert.deepEqual(wrong, []);
  const { scripts } = JSON.parse(await readFile(new URL("package.json", root), "utf8")) as { scripts: Record<string, string> };
  for (const name of ["dev", "prebuild", "build", "start"]) assert.doesNotMatch(scripts[name]!, /app-local/);
});

test("without the runner there is no team, and the routes answer 404", async () => {
  assert.equal(teamSource(), null);
  for (const [method, person] of [["GET", undefined], ["POST", undefined], ["POST", "someone"]] as const)
    assert.equal((await teamRoute(new Request("http://127.0.0.1/api/vendor/team/test-one", { method }), "test-one", person)).status, 404);
});
