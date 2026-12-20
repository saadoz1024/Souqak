import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createAuth } from "../lib/server/auth.ts";
import { createMerchantHandover } from "../lib/server/merchant-handover.ts";
import { createTeamRepository } from "../lib/server/team-repository.ts";

const migration = await readFile(
  new URL("../db/migrations/2026-12-13-team-state.sql", import.meta.url), "utf8");

async function openEmbedded(t) {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(migration);
  return { connect: async () => ({
    async query(sql, values) {
      const { rows, affectedRows } = await db.query(sql, values);
      return { rows, rowCount: affectedRows };
    },
    release() {},
  }) };
}

// The native launcher must create a fresh database for this suite.
export async function checkHandover(pool, concurrent) {
  let now = 1000, confirmation;
  const clock = () => now;
  const auth = createAuth(clock, (_email, _purpose, proof) => { confirmation = proof; });
  function signIn(name) {
    const email = `${name}@merchant.example`;
    const pass = randomBytes(32).toString("hex");
    assert.ok(auth.register(email, pass).ok);
    assert.ok(auth.confirm(confirmation).ok);
    const login = auth.signIn(email, pass);
    assert.ok(login.ok);
    return { session: login.session, userId: auth.resolve(login.session).accountId };
  }
  const owner = signIn("owner"), secondOwner = signIn("second-owner");
  const manager = signIn("manager"), recipient = signIn("recipient"), other = signIn("other");
  const grant = { permissions: ["vendor.catalog.read"], owner: false, manage: false };
  const seeds = (merchantId, account) => ({
    ...grant, merchantId, userId: account.userId, owner: true, manage: true,
  });
  const inbox = new Map();
  const open = merchantId => createTeamRepository(pool, auth, merchantId, clock, (id, proof) => {
    inbox.set(id, proof);
    return true;
  });
  const alpha = open("prebuilt"), beta = open("second");
  assert.ok(await alpha.initialize([seeds("prebuilt", owner), {
    ...seeds("prebuilt", manager), owner: false,
  }]));
  assert.ok(await beta.initialize([seeds("second", secondOwner)]));

  let handle = createMerchantHandover(pool, auth, ["prebuilt", "second"], clock);
  function request(account, store, proof) {
    const headers = account ? { authorization: "Bearer " + account.session } : {};
    const init = proof === undefined ? { headers } : {
      method: "POST", body: proof, headers: { ...headers, "content-type": "text/plain" },
    };
    return handle(new Request("http://localhost/stores/" + store, init), store);
  }

  assert.ok(await alpha.invite("0", manager.session, recipient.userId, grant));
  assert.ok(await alpha.change("1", owner.session, manager.userId, grant));
  assert.equal((await request(recipient, "prebuilt", inbox.get(recipient.userId))).status, 403);
  assert.ok(await alpha.invite("2", owner.session, recipient.userId, grant));
  now += 3_600_000;
  assert.equal((await request(recipient, "prebuilt", inbox.get(recipient.userId))).status, 403);
  assert.ok(await alpha.invite("3", owner.session, recipient.userId, grant));
  const proof = inbox.get(recipient.userId);
  assert.ok(await beta.invite("0", secondOwner.session, recipient.userId, grant));

  assert.equal((await request(null, "prebuilt", proof)).status, 401);
  assert.equal((await request(other, "prebuilt", proof)).status, 403);
  assert.equal((await request(recipient, "prebuilt")).status, 403);
  assert.equal((await request(recipient, "second", proof)).status, 403);
  assert.equal((await request(recipient, "unconfigured", proof)).status, 403);
  assert.equal((await request(recipient, "prebuilt", proof + "a")).status, 400);
  const accept = async () => (await request(recipient, "prebuilt", proof)).status;
  const outcomes = concurrent ? await Promise.all([accept(), accept()]) : [await accept(), await accept()];
  assert.deepEqual(outcomes.sort(), [204, 403]);

  const reopened = open("prebuilt");
  handle = createMerchantHandover(pool, auth, ["prebuilt", "second"], clock);
  assert.equal(await accept(), 403);
  const view = await request(recipient, "prebuilt");
  assert.equal(view.status, 200);
  assert.equal(view.headers.get("cache-control"), "no-store");
  assert.deepEqual(await view.json(), { merchantId: "prebuilt" });
  assert.equal((await request(recipient, "second")).status, 403);
  const accepted = await reopened.read();
  assert.equal(accepted.revision, "5");
  assert.equal(accepted.memberships.filter(member => member.userId === recipient.userId).length, 1);
  assert.equal(accepted.audit.filter(entry => entry.action === "accept").length, 1);
  assert.ok(await reopened.remove("5", owner.session, recipient.userId));
  assert.equal((await request(recipient, "prebuilt")).status, 403);
}

test("authenticated merchant handover through the request handler (embedded)", async t => {
  await checkHandover(await openEmbedded(t), false);
});
