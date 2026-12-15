import assert from "node:assert/strict";
import test from "node:test";
import { createActorResolver } from "../lib/server/actor.ts";
import { createDocumentService } from "../lib/server/document-service.ts";

const order = { kind: "order", id: "o1" } as const;
const request = { kind: "request", id: "r1" } as const;
const grants = ["supplier.order.read", "supplier.document.read", "factory.request.read", "factory.attachment.read"];
const item = { id: "d1", bytes: 1, mediaType: "image/png" };

function fixture(version = "v1") {
  const member = { userId: "a", merchantId: "m", active: true, permissions: [...grants], membershipVersion: version };
  const durable = structuredClone(member);
  const members = () => [member];
  const actor = createActorResolver({ resolve: () => ({ accountId: "a", expiresAt: 10000 }) },
    () => ({ memberships: members(), orders: [], requests: [], files: [], products: [] }));
  const select = () => actor.select("s", "m");
  const generation = select();
  const calls: string[] = [];
  const hooks = { reads: 0, onRead: () => {}, fail: "", after: () => {}, release: () => {} };
  const service = createDocumentService(actor, members, async account => {
    assert.equal(account, "a");
    calls.push("connect");
    return {
      async query(sql, args) {
        calls.push(sql);
        if (hooks.fail && sql.includes(hooks.fail)) throw new Error("private detail");
        if (sql.includes("AS \"mediaType\"")) {
          assert.deepEqual(args.slice(0, 3), ["m", "o1", null]);
          hooks.after();
          return { rows: [{ ...item, internal: true }], rowCount: 1 };
        }
        return { rows: [{ ok: true }], rowCount: 1 };
      },
      release(discard) { calls.push(discard ? "discard" : "release"); hooks.release(); },
    };
  }, async merchant => {
    assert.equal(merchant, "m");
    hooks.reads++;
    hooks.onRead();
    return { memberships: [durable] };
  });
  return { service, generation, member, durable, select, calls, hooks };
}

test("each missing grant denies its pair before checkout, even with other permissions", async () => {
  for (const [i, grant] of grants.entries()) {
    const { service, generation, member, calls } = fixture();
    member.permissions = grants.filter(p => p !== grant);
    const parent = i < 2 ? order : request;
    assert.equal(await service.read("s", generation, parent, "d1"), null);
    assert.deepEqual(await service.list("s", generation, parent), []);
    assert.deepEqual(calls, []);
  }
  const { service, generation, calls } = fixture("");
  assert.deepEqual(await service.list("s", generation, order), []);
  assert.deepEqual(calls, []);
});

test("snapshot input, project only references and refuse stale results through release", async () => {
  const { service, generation, select, member, hooks, calls } = fixture();
  const parent: { kind: "order" | "request"; id: string } = { ...order };
  const pending = service.list("s", generation, parent);
  parent.kind = "request";
  assert.deepEqual(await pending, [item]);
  assert.deepEqual(calls.slice(-2), ["COMMIT", "release"]);
  hooks.after = () => { member.permissions = grants.slice(1); };
  assert.equal(await service.read("s", generation, order, "d1"), null);
  assert.deepEqual(calls.slice(-2), ["ROLLBACK", "release"]);
  member.permissions = grants;
  hooks.after = () => {};
  hooks.release = select;
  assert.deepEqual(await service.list("s", generation, order), []);
});

test("errors are redacted and uncertain leases discarded", async () => {
  for (const fail of ["BEGIN", "set_config", "AS \"mediaType\"", "COMMIT", "ROLLBACK", "release"]) {
    const { service, generation, hooks, calls, select } = fixture();
    hooks.fail = fail;
    if (fail === "ROLLBACK") hooks.after = select;
    if (fail === "release") hooks.release = () => { throw new Error("private detail"); };
    await assert.rejects(service.list("s", generation, order), { message: "Documents unavailable" });
    if (["BEGIN", "ROLLBACK", "COMMIT"].includes(fail)) assert.equal(calls.at(-1), "discard");
    else if (fail !== "release") assert.deepEqual(calls.slice(-2), ["ROLLBACK", "release"]);
  }
});

test("durable authority independently requires both grants, identity and current version", async () => {
  for (const [i, grant] of grants.entries()) {
    const { service, generation, durable, calls } = fixture();
    durable.permissions = grants.filter(p => p !== grant);
    const parent = i < 2 ? order : request;
    assert.equal(await service.read("s", generation, parent, "d1"), null);
    assert.deepEqual(await service.list("s", generation, parent), []);
    assert.deepEqual(calls, []);
  }
  for (const patch of [{ userId: "b" }, { merchantId: "n" }, { active: false }, { membershipVersion: "v2" }]) {
    const { service, generation, durable, calls } = fixture();
    Object.assign(durable, patch);
    assert.deepEqual(await service.list("s", generation, order), []);
    assert.deepEqual(calls, []);
  }
});

test("bounded response verification and final selection check after durable await", async () => {
  const { service, generation, hooks, calls, select } = fixture();
  hooks.onRead = () => { if (hooks.reads === 2) select(); };
  assert.deepEqual(await service.list("s", generation, order), []);
  assert.equal(hooks.reads, 2);
  assert.equal(calls.filter(c => c === "release").length, 2);
});

test("durable failures before checkout or after release never fall back to J2", async () => {
  for (const failure of [1, 2]) {
    const { service, generation, hooks, calls } = fixture();
    hooks.onRead = () => { if (hooks.reads === failure) throw new Error("private detail"); };
    await assert.rejects(service.list("s", generation, order), { message: "Documents unavailable" });
    if (failure === 1) assert.deepEqual(calls, []);
    else assert.equal(calls.at(-1), "release");
  }
});

test("final release downgrade is denied while the actor cache stays authorized", async () => {
  const { service, generation, hooks, durable, calls } = fixture();
  let releases = 0;
  hooks.release = () => { if (++releases === 2) durable.permissions = grants.slice(1); };
  assert.deepEqual(await service.list("s", generation, order), []);
  assert.equal(releases, 2);
  assert.equal(calls.at(-1), "release");
});

test("construction requires a separate durable reader", () => {
  assert.throws(() => {
    // @ts-expect-error Old three-argument wiring must also fail at runtime.
    createDocumentService({ resolveSelection: () => null }, () => [], async () => { throw Error(); });
  }, /Durable team reader required/);
});
