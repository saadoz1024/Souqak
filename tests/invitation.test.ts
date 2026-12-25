import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptInvitation, firstPage, invitationAddress, invitationView, type Invitation } from "../lib/invitation.ts";
import { nextPage } from "../lib/sign-in.ts";

test("only our own answer counts as accepted", async () => {
  const send = (status: number, body: unknown) => async () => Response.json(body, { status });
  assert.deepEqual(await acceptInvitation("a", "i", send(200, { result: { store: "s", status: "active" } })), { store: "s", status: "active" });
  assert.deepEqual(await acceptInvitation("a", "i", send(200, "hotel")), { refusal: "unconfirmed" });
  for (const [status, error] of [[404, "missing"], [409, "expired"], [409, "taken"], [409, "other_account"], [401, "signed_out"]] as const)
    assert.deepEqual(await acceptInvitation("a", "i", send(status, { error })), { refusal: error });
  assert.deepEqual(await acceptInvitation("a", "i", send(503, { error: "unavailable" })), { refusal: "failed" });
  assert.deepEqual(await acceptInvitation("a", "i", async () => { throw Error(); }), { refusal: "unconfirmed" });
});

const invitation = (id: string, expired = false): Invitation =>
  ({ id, store: { id: "shop", name: "Store of " + id }, role: "orders", permissions: ["vendor.catalog.read"], expiresAt: "2027-01-10T00:00:00Z", expired });

test("the person's answer stays when the page is read again, although the invitation is gone from the list", () => {
  const to = invitation("a"), one = to, joined = { store: "shop", status: "active" as const, to };
  // Read again in the other language, without an answer from the server, and with an invitation that came since.
  for (const [kind, list] of [["open", [to]], ["none", []], ["failed", []], ["open", [invitation("b")]]] as const)
    assert.deepEqual(invitationView(kind, list, joined), { at: "joined", one, store: "shop", status: "active" }, kind + list.length);
  for (const refusal of ["missing", "expired", "taken"] as const)
    assert.deepEqual(invitationView("none", [], { refusal, to }), { at: "ended", why: refusal });
  // After any other refusal the invitation can still be there, so the list says it.
  assert.deepEqual(invitationView("open", [to], { refusal: "failed", to }), { at: "open", one });
  assert.deepEqual(invitationView("none", [], { refusal: "unconfirmed", to }), { at: "none" });
});

test("before an answer the list decides", () => {
  const one = invitation("a");
  assert.deepEqual(invitationView("open", [one], null), { at: "open", one });
  assert.deepEqual(invitationView("open", [one, invitation("b")], null), { at: "choose" });
  assert.deepEqual(invitationView("open", [invitation("a", true)], null), { at: "ended", why: "expired" });
  for (const kind of ["none", "failed", "closed"] as const) assert.deepEqual(invitationView(kind, [], null), { at: kind });
});

test("the dashboard opens only on a page that these rights open", () => {
  assert.equal(firstPage("s", ["vendor.order.read", "vendor.catalog.read"]), "/vendor/products?store=s");
  assert.equal(firstPage("s", ["vendor.team.read"]), "/vendor/staff?store=s");
  assert.equal(firstPage("s", ["vendor.money.read"]), null);
});

test("signing in leads back to the invitation", () => {
  assert.equal(nextPage(invitationAddress("some-id")), "/invitation?id=some-id");
  assert.equal(invitationAddress(""), "/invitation");
});
