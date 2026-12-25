import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptInvitation, firstPage, invitationAddress } from "../lib/invitation.ts";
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

test("the dashboard opens only on a page that these rights open", () => {
  assert.equal(firstPage("s", ["vendor.order.read", "vendor.catalog.read"]), "/vendor/products?store=s");
  assert.equal(firstPage("s", ["vendor.team.read"]), "/vendor/staff?store=s");
  assert.equal(firstPage("s", ["vendor.money.read"]), null);
});

test("signing in leads back to the invitation", () => {
  assert.equal(nextPage(invitationAddress("some-id")), "/invitation?id=some-id");
  assert.equal(invitationAddress(""), "/invitation");
});
