import assert from "node:assert/strict";
import { test } from "node:test";
import { permits, shopperPermits, staffActions, staffPermits, type Membership, type Session } from "../lib/membership.ts";

const session: Session = { userId: "user-a", merchantId: "merchant-a" };
const read = "vendor.catalog.read";
const member: Membership = { ...session, active: true, permissions: [read] };

for (const action of [
  "vendor.catalog.read",
  "vendor.catalog.publish",
  "supplier.order.read",
  "supplier.document.read",
  "investor.metrics.read",
  "factory.request.read",
  "factory.attachment.read",
]) {
  test(`${action} requires an explicit grant and the same merchant`, () => {
    const granted = { ...member, permissions: [action] };
    assert.equal(permits(session, [granted], action, "merchant-a"), true);
    assert.equal(permits(session, [granted], action, "merchant-b"), false);
    assert.equal(permits(session, [{ ...member, permissions: [] }], action, "merchant-a"), false);
  });
}

test("guests and users without membership have no private access", () => {
  assert.equal(permits(null, [member], read, "merchant-a"), false);
  assert.equal(permits(session, [], read, "merchant-a"), false);
});

test("a grant cannot be borrowed from another user or another selected merchant", () => {
  const otherUser = { ...member, userId: "user-b" };
  const otherMerchant = { ...member, merchantId: "merchant-b" };
  const unprivileged = { ...member, permissions: [] };
  assert.equal(permits(session, [otherUser, unprivileged], read, "merchant-a"), false);
  assert.equal(permits(session, [otherMerchant], read, "merchant-a"), false);
  assert.equal(permits(session, [member, otherMerchant], read, "merchant-b"), false);
  assert.equal(permits(session, [otherUser, member, otherMerchant], read, "merchant-a"), true);
});

test("inactive or duplicate matching records deny access regardless of order", () => {
  const inactive = { ...member, active: false };
  for (const records of [[inactive], [member, member], [member, inactive], [inactive, member]]) {
    assert.equal(permits(session, records, read, "merchant-a"), false);
  }
});

test("a role name and a catalog read grant do not authorize publication", () => {
  const named = { ...member, role: "owner" };
  assert.equal(permits(session, [named], "vendor.catalog.publish", "merchant-a"), false);
  const publisher = { ...member, permissions: [read, "vendor.catalog.publish"] };
  assert.equal(permits(session, [publisher], "vendor.catalog.publish", "merchant-a"), true);
});

test("unknown actions and malformed grants fail closed even alongside a known grant", () => {
  for (const action of [
    "investor.metrics.write", "owner", "*", "vendor.*", "Vendor.catalog.read",
    "vendor.catalog.read ", "vendor.catalog.read\n", "toString", "",
  ]) {
    const invalid = { ...member, permissions: [read, action] };
    assert.equal(permits(session, [invalid], action, "merchant-a"), false);
    assert.equal(permits(session, [invalid], read, "merchant-a"), false);
  }
});

test("matching malformed IDs cannot authorize each other", () => {
  for (const id of ["", "A", "a_b", "-a", "a-", "a--b", "a b", "a/b", "a\n", "١", 1, null]) {
    const user = { ...member, userId: id } as Membership;
    const merchant = { ...member, merchantId: id } as Membership;
    assert.equal(permits(user, [user], read, "merchant-a"), false);
    assert.equal(permits(merchant, [merchant], read, merchant.merchantId), false);
  }
  const short = { ...member, userId: "u1", merchantId: "m1" };
  assert.equal(permits(short, [short], read, "m1"), true);
});

test("malformed runtime inputs deny access without throwing", () => {
  for (const invalid of [undefined, null, true, 1, "", {}, []] as unknown[]) {
    assert.equal(permits(invalid as Session, [member], read, "merchant-a"), false);
    assert.equal(permits(session, invalid as Membership[], read, "merchant-a"), false);
    assert.equal(permits(session, [member, invalid as Membership], read, "merchant-a"), false);
    assert.equal(permits(session, [member], invalid as string, "merchant-a"), false);
    assert.equal(permits(session, [member], read, invalid as string), false);
  }
});

test("inherited identity and grant fields are not trusted record fields", () => {
  assert.equal(permits(Object.create(session), [member], read, "merchant-a"), false);
  const inherited = Object.assign(Object.create(member), session);
  assert.equal(permits(session, [inherited], read, "merchant-a"), false);
});

test("membership fields require a boolean and a list of known strings", () => {
  for (const invalid of [
    { ...member, active: "true" },
    { ...member, active: 1 },
    { ...member, permissions: read },
    { ...member, permissions: null },
    { ...member, permissions: [read, 1] },
    { ...member, permissions: [read, , read] },
  ]) {
    assert.equal(permits(session, [invalid as Membership], read, "merchant-a"), false);
  }
});

test("a shopper name needs only a valid account, and never counts as a store grant", () => {
  const own = "shopper.basket.own";
  assert.equal(shopperPermits("user-a", own), true);
  for (const action of [read, "vendor.team.invite", "shopper.basket", "shopper.*", "Shopper.basket.own", "toString", "", null])
    assert.equal(shopperPermits("user-a", action as string), false, String(action));
  for (const account of ["", "A", "a b", "a\n", 1, null, undefined, {}])
    assert.equal(shopperPermits(account as string, own), false, String(account));
  assert.equal(permits(session, [{ ...member, permissions: [own] }], own, "merchant-a"), false);
});

test("a staff name must be known and granted, and no other name counts as one", () => {
  // The list is still empty: the first staff name brings this loop to life.
  for (const action of staffActions) {
    assert.equal(staffPermits([action], action), true, action);
    for (const granted of [[], [read], action, null, undefined])
      assert.equal(staffPermits(granted as string[], action), false, action);
    assert.equal(permits(session, [{ ...member, permissions: [action] }], action, "merchant-a"), false, action);
  }
  for (const action of [read, "vendor.team.invite", "shopper.basket.own", "souqak.unknown.read", "toString", ""])
    assert.equal(staffPermits([action], action), false, action);
});
