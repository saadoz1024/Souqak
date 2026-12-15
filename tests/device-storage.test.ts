import test from "node:test";
import assert from "node:assert/strict";
import { accessDevice, key, withDeviceLock } from "../lib/device-storage.ts";
import { pendingEdits } from "../lib/device-journal.ts";
import { entries } from "../lib/data.ts";
import { publicCatalog } from "../lib/catalog.ts";
import { restore } from "../lib/basket.ts";

const products = publicCatalog(entries);

// Only the guest record is modeled. Queueing a put does not commit it.
// Pause completion to distinguish accepted requests from durable state.
function device(t: test.TestContext) {
  function storage() {
    const values = new Map<string, string>();
    return {
      get length() {
        return values.size;
      },
      key(i: number) {
        return [...values.keys()][i] ?? null;
      },
      getItem(k: string) {
        return values.get(k) ?? null;
      },
      setItem(k: string, v: string) {
        values.set(k, v);
      },
      removeItem(k: string) {
        values.delete(k);
      },
    };
  }
  const local = storage(),
    session = storage();
  let committed: string | null | undefined;
  let hold = false;
  const queued = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const db = {
    close() {},
    transaction() {
      let next = committed,
        aborted = false;
      const read = { result: committed, onsuccess: () => {} };
      const tx = {
        objectStore: () => ({
          get: (k: string) => {
            assert.equal(k, key);
            return read;
          },
          put: (v: string | null, k: string) => {
            assert.equal(k, key);
            next = v;
            queued.resolve();
          },
        }),
        abort() {
          aborted = true;
        },
        onabort: () => {},
        oncomplete: () => {},
      };
      queueMicrotask(async () => {
        read.onsuccess();
        if (hold) await finish.promise;
        if (aborted) return tx.onabort();
        committed = next;
        tx.oncomplete();
      });
      return tx;
    },
  };
  const indexedDB = {
    open() {
      const req = { result: db, onsuccess: () => {} };
      queueMicrotask(() => req.onsuccess());
      return req;
    },
  };
  for (const [name, value] of Object.entries({
    localStorage: local,
    sessionStorage: session,
    indexedDB,
  })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, name, old);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  return {
    local,
    session,
    get committed() {
      return committed;
    },
    pause() {
      hold = true;
    },
    queued: queued.promise,
    release: () => finish.resolve(),
  };
}

test("a malformed migration still warns on a second locked read until replacement", async (t) => {
  const db = device(t);
  db.local.setItem(key, "{broken");
  const read = () => withDeviceLock(() => accessDevice(products));
  await assert.rejects(read(), /Unreadable previous basket/);
  await assert.rejects(read(), /Unreadable previous basket/);
  const next = JSON.stringify({ items: { iphone: 1 }, saved: [] });
  await accessDevice(products, () => next);
  assert.equal(await read(), next);
});

test("an edit queued behind the lock survives losing the original page before grant", async (t) => {
  const db = device(t);
  const ready = Promise.withResolvers<void>(),
    release = Promise.withResolvers<void>();
  const blocker = navigator.locks.request(key, async () => {
    ready.resolve();
    await release.promise;
  });
  await ready.promise;
  let navigated = false;
  const attempt = withDeviceLock(
    async () => {
      if (!navigated) throw Error("edit got the lock too soon");
      // The old page has gone. Its callback cannot perform any writes.
    },
    { slug: "iphone", delta: 1 },
  );
  navigated = true;
  assert.equal(db.committed, undefined);
  release.resolve();
  await Promise.all([blocker, attempt]);
  const read = () =>
    withDeviceLock(() => accessDevice(products, undefined, pendingEdits()));
  const value = await read();
  assert.equal(
    restore(value ?? '{"items":{},"saved":[]}', products).items.iphone,
    1,
  );
  assert.equal(await read(), value);
});

test("accessDevice resolves only on transaction completion", async (t) => {
  const db = device(t);
  db.pause();
  let acknowledged = false;
  const write = accessDevice(products, () =>
    JSON.stringify({ items: { iphone: 1 }, saved: [] }),
  ).then((raw) => {
    acknowledged = true;
    return raw;
  });
  await db.queued;
  assert.equal(db.committed, undefined);
  assert.equal(acknowledged, false);
  db.release();
  assert.equal(await write, db.committed);
});

test("recovery preserves an independent edit and cannot repeat a committed delta if cleanup fails", async (t) => {
  const db = device(t);
  await withDeviceLock(async () => {}, { slug: "iphone", delta: 1 });
  const pending = pendingEdits();
  assert.equal(pending.length, 1);
  await accessDevice(products, () =>
    JSON.stringify({ items: { iphone: 1 }, saved: ["watch"] }),
  );
  const remove = db.local.removeItem;
  db.local.removeItem = () => {
    throw Error("cleanup refused");
  };
  const first = await accessDevice(products, undefined, pending);
  assert.deepEqual(restore(first!, products), {
    items: { iphone: 2 },
    saved: ["watch"],
  });
  assert.deepEqual(pendingEdits(), pending);
  db.local.removeItem = remove;
  assert.equal(await accessDevice(products, undefined, pendingEdits()), first);
  assert.deepEqual(pendingEdits(), []);
});

test("clear beats an interrupted edit, including stale replay from a different tab", async (t) => {
  const db = device(t);
  db.local.setItem("unrelated", "keep");
  await withDeviceLock(async () => {}, { slug: "iphone", delta: 2 });
  await withDeviceLock(async () => {}, { slug: "watch", saved: true });
  const ids = pendingEdits();
  assert.equal(ids.length, 2);
  const cleared = await accessDevice(products, "clear");
  assert.equal(db.local.length, 1);
  assert.equal(db.local.getItem("unrelated"), "keep");
  assert.equal(await accessDevice(products, undefined, ids), cleared);
  assert.deepEqual(restore(cleared!, products), { items: {}, saved: [] });
});

test("pending changes preserve order, clamp quantities and ignore unpublished slugs", async (t) => {
  device(t);
  for (const edit of [
    { slug: "iphone", delta: 99 },
    { slug: "iphone", delta: 1 },
    { slug: "watch", saved: true },
    { slug: "watch", saved: false },
    { slug: "draft-demo", delta: 1 },
    { slug: "inactive-demo", saved: true },
    { slug: "charger", delta: 1.5 },
  ]) {
    await withDeviceLock(async () => {}, edit);
  }
  const value = await accessDevice(products, undefined, pendingEdits());
  assert.deepEqual(restore(value!, products), {
    items: { iphone: 99 },
    saved: [],
  });
  assert.deepEqual(pendingEdits(), []);
});
