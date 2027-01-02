import assert from "node:assert/strict";

const list = "vendor.customers.read";
const history = "vendor.customer.history.read";
const sampleCustomer = "vendor-customer-sample";
const emptyCustomer = "vendor-customer-empty";
const uncoveredCustomer = "vendor-customer-uncovered";
const sampleCity = { en: "Valley City", ar: "مدينة الوادي" };

export function createCustomersFixture(owners = [
  { merchantId: "fixture-merchant-a", storeId: "customers-sample" },
  { merchantId: "fixture-merchant-b", storeId: "customers-sample" },
]) {
  const snapshots = owners.map((owner, index) => ({
    ...owner,
    customers: index === 0 ? [
      { customerRef: sampleCustomer, city: sampleCity, historyCovered: true },
      { customerRef: "vendor-customer-inactive", city: null, historyCovered: true },
      { customerRef: emptyCustomer, city: null, historyCovered: true },
      { customerRef: uncoveredCustomer, city: null, historyCovered: false },
    ] : [{ customerRef: sampleCustomer, city: null, historyCovered: true }],
    orders: index === 0 ? [
      { customerRef: sampleCustomer, placed: "2026-11-15T21:00:00Z",
        fulfilled: "2026-12-13T21:00:00Z", returned: "2026-12-15T00:00:00Z" },
      { customerRef: sampleCustomer, placed: "2026-09-16T21:00:00Z" },
      { customerRef: sampleCustomer, placed: "2026-09-16T20:59:59.999Z" },
      { customerRef: sampleCustomer, placed: "2026-12-15T00:00:00.001Z" },
      { customerRef: "vendor-customer-inactive", placed: "2026-11-15T20:59:59.999Z",
        fulfilled: "2026-12-14T10:00:00Z" },
      { customerRef: uncoveredCustomer, placed: "2026-12-15T00:00:00.001Z" },
    ] : [{ customerRef: sampleCustomer, placed: "2026-10-15T00:00:00Z" }],
  }));
  return { owners, source: { async load(merchantId) {
    const matches = snapshots.filter(snapshot => snapshot.merchantId === merchantId);
    return matches.length === 1 ? structuredClone(matches[0]) : null;
  } } };
}

export async function signInReviewPerson(origin, person) {
  const response = await fetch(origin + "/api/account/sign-in", {
    method: "POST", headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ email: person.email, password: person.password }),
  });
  assert.equal(response.status, 200);
  const cookie = response.headers.getSetCookie().find(value => value.startsWith("souqak-session-"));
  assert.ok(cookie, "The stored sign-in sets a local session cookie");
  return cookie.split(";")[0];
}

export async function readReview(origin, person, cookie, action, parentId, input = {}, extraHeaders = {}) {
  const response = await fetch(origin + "/api/local-vendor/review", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json",
      Cookie: cookie, "X-Souqak-Account": person.accountId, ...extraHeaders },
    body: JSON.stringify({ action, parentId, input }),
  });
  assert.equal(response.headers.get("cache-control"), "no-store");
  return { status: response.status, body: await response.json() };
}

export default async function mountedCustomers({ origin, people, as, registerVendorReview, selectVendorReview }) {
  const { vendor, shopper } = people;
  const merchantId = "test-one";
  const parentId = "customers-sample";
  const { source } = createCustomersFixture([{ merchantId, storeId: parentId }]);
  const cookie = await signInReviewPerson(origin, vendor);
  const ask = (...args) => readReview(origin, vendor, cookie, ...args);
  const closed = { status: 404, body: { error: "closed" } };
  const denied = { status: 403, body: { error: "denied" } };
  const registerList = selectedSource => registerVendorReview({
    person: vendor, merchantId, action: list, parent: { kind: "store", id: parentId }, source: selectedSource,
  });
  assert.equal(await selectVendorReview({ person: vendor, cookie, merchantId }), true);
  registerList(source);
  const earlier = process.env.SOUQAK_LOCAL_VENDOR_REVIEW;
  delete process.env.SOUQAK_LOCAL_VENDOR_REVIEW;
  try {
    assert.deepEqual(await ask(list, parentId), closed);
    process.env.SOUQAK_LOCAL_VENDOR_REVIEW = "1";
    assert.deepEqual(await ask(list, parentId, {}, { Forwarded: "for=127.0.0.1" }), closed);
    assert.deepEqual(await ask(list, parentId, {}, { "X-Forwarded-For": "127.0.0.1" }), closed);
    assert.deepEqual(await ask(list, parentId, {}, { Origin: "http://127.0.0.1:1" }), closed);
    assert.deepEqual(await ask(history, sampleCustomer), denied);
    assert.deepEqual(await ask(list, sampleCustomer), denied);
    assert.deepEqual(await ask(list, parentId, { merchantId: "test-two" }),
      { status: 400, body: { error: "invalid" } });
    const approved = await ask(list, parentId);
    assert.deepEqual(approved, { status: 200, body: { result: { rows: [
      { customerRef: sampleCustomer, city: sampleCity, activity: "recent" },
      { customerRef: "vendor-customer-inactive", city: null, activity: "inactive" },
      { customerRef: emptyCustomer, city: null, activity: "unknown" },
      { customerRef: uncoveredCustomer, city: null, activity: "unknown" },
    ] } } });

    const otherCookie = await signInReviewPerson(origin, shopper);
    assert.equal(await selectVendorReview({ person: shopper, cookie: otherCookie, merchantId }), false);
    registerVendorReview({ person: shopper, merchantId, action: list, parent: { kind: "store", id: parentId }, source });
    assert.deepEqual(await readReview(origin, shopper, otherCookie, list, parentId), denied);
    assert.deepEqual(await readReview(origin, shopper, cookie, list, parentId), denied);

    for (const id of [sampleCustomer, uncoveredCustomer, emptyCustomer]) {
      registerVendorReview({ person: vendor, merchantId, action: history, parent: { kind: "customer", id }, source });
    }
    assert.deepEqual(await ask(history, sampleCustomer), { status: 200, body: { result: { events: [
      { kind: "returned", date: "2026-12-15" }, { kind: "fulfilled", date: "2026-12-14" },
      { kind: "placed", date: "2026-11-16" }, { kind: "placed", date: "2026-09-17" },
    ] } } });
    assert.deepEqual(await ask(history, uncoveredCustomer), { status: 200, body: { result: null } });
    assert.deepEqual(await ask(history, emptyCustomer), { status: 200, body: { result: { events: [] } } });

    const entered = Promise.withResolvers();
    const released = Promise.withResolvers();
    registerList({ async load(merchant) {
      entered.resolve();
      await released.promise;
      return source.load(merchant);
    } });
    const waiting = ask(list, parentId);
    try {
      await Promise.race([entered.promise, waiting.then(() => assert.fail("The read must reach its registered loader"))]);
      assert.equal(await selectVendorReview({ person: vendor, cookie, merchantId }), true);
    } finally {
      released.resolve();
    }
    assert.deepEqual(await waiting, denied);
    registerList({ async load() { throw Error("Synthetic loader failure"); } });
    assert.deepEqual(await ask(list, parentId), { status: 503, body: { error: "unavailable" } });
    registerList(source);
    await as(null, "UPDATE souqak.stores SET active=false WHERE id=$1", [merchantId]);
    assert.deepEqual(await ask(list, parentId), denied);
    await as(null, "UPDATE souqak.stores SET active=true WHERE id=$1", [merchantId]);
    assert.deepEqual(await ask(list, parentId), approved);
    const membershipVersion = "vendor-review-test-next";
    const membership = () => as(null, "SELECT permissions FROM souqak.memberships WHERE merchant_id=$1 AND user_id=$2",
      [merchantId, vendor.accountId]);
    const beforeVersionChange = await membership();
    const [changed] = await as(null, `UPDATE team_private.state
      SET payload=jsonb_set(payload,'{members,0,1}',
        payload#>'{members,0,1}' || jsonb_build_object('membershipVersion',$2::text,'permissions',member.permissions))
      FROM souqak.memberships member WHERE team_private.state.merchant_id=$1
        AND member.merchant_id=$1 AND member.user_id=$3
      RETURNING payload#>>'{members,0,1,membershipVersion}' AS version`,
    [merchantId, membershipVersion, vendor.accountId]);
    assert.equal(changed?.version, membershipVersion);
    assert.deepEqual(await membership(), beforeVersionChange);
    assert.deepEqual(await ask(list, parentId), denied);
    assert.equal(await selectVendorReview({ person: vendor, cookie, merchantId }), true);
    assert.deepEqual(await ask(list, parentId), approved);
    await as(null, "UPDATE souqak.memberships SET active=false WHERE user_id=$1 AND merchant_id=$2",
      [vendor.accountId, merchantId]);
    assert.deepEqual(await ask(list, parentId), denied);
    console.log("PASS mounted customer fixture, default off, direct ingress, exact rights, fresh selection and live membership");
  } finally {
    if (earlier === undefined) delete process.env.SOUQAK_LOCAL_VENDOR_REVIEW;
    else process.env.SOUQAK_LOCAL_VENDOR_REVIEW = earlier;
  }
}
