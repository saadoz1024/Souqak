import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createAuth } from "../lib/server/auth.ts";

export const cedar = "pilot-cedar";
export const dune = "pilot-dune";
export const checkoutGrant = "shopper.checkout.submit";

export function createCheckoutAuthFixture() {
  let now = 1_000;
  const inbox = new Map();
  const authority = new Map();
  const auth = createAuth(() => now, (recipient, purpose, proof) => {
    assert.equal(purpose, "confirmation");
    inbox.set(recipient, proof);
  });

  function registerShopper(label, revision, key) {
    const contact = `checkout-${label}@example.invalid`;
    const phrase = randomUUID();
    assert.equal(auth.register(contact, phrase).ok, true);
    const proof = inbox.get(contact);
    assert.ok(proof, "fixture confirmation was delivered");
    assert.equal(auth.confirm(proof).ok, true);
    inbox.delete(contact);
    const login = auth.signIn(contact, phrase);
    assert.equal(login.ok, true);
    const principal = auth.resolve(login.session);
    assert.ok(principal, "fixture shopper signed in");
    authority.set(principal.accountId, new Set());
    return Object.freeze({
      ...principal,
      session: login.session,
      dbUser: `sq_checkout_shopper_${label}`,
      selection: Object.freeze({
        merchantId: cedar,
        basketRevision: revision,
        requestKey: `00000000-0000-4000-8000-${String(key).padStart(12, "0")}`,
      }),
    });
  }

  const a = registerShopper("a", "2", 1);
  // Expire A independently while B remains signed in.
  now++;
  const b = registerShopper("b", "1", 2);
  assert.notEqual(a.accountId, b.accountId);

  function grant(shopper, capability = checkoutGrant, merchant = cedar) {
    const grants = authority.get(shopper.accountId);
    assert.ok(grants, "grant belongs to a fixture shopper");
    const scope = `${capability}:${merchant}`;
    grants.add(scope);
    return () => grants.delete(scope);
  }

  grant(a, "shopper.basket.own");
  grant(b, "shopper.basket.own");
  grant(a, "shopper.stock.reserve");

  return {
    auth, a, b, grant,
    permits: (accountId, capability, merchant) => authority.get(accountId)?.has(`${capability}:${merchant}`) === true,
    expireA: () => { now = a.expiresAt; },
  };
}
