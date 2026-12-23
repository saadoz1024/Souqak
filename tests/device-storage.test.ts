import test from "node:test";
import assert from "node:assert/strict";
import {
  accessDevice,
  clearBasketAtRevision,
  key,
  withDeviceLock,
} from "../lib/device-storage.ts";
import { pendingEdits, stageEdit } from "../lib/device-journal.ts";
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
  let holdAfterPut = false;
  let abortNext = false;
  const queued = Promise.withResolvers<void>();
  const putSucceeded = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const db = {
    close() {},
    transaction() {
      let next = committed,
        aborted = false;
      const read = { result: committed, onsuccess: () => {} };
      const write = { onsuccess: () => {} };
      let putting = false;
      const tx = {
        objectStore: () => ({
          get: (k: string) => {
            assert.equal(k, key);
            return read;
          },
          put: (v: string | null, k: string) => {
            assert.equal(k, key);
            next = v;
            putting = true;
            queued.resolve();
            return write;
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
        if (!aborted && !abortNext && putting) {
          write.onsuccess();
          putSucceeded.resolve();
          if (holdAfterPut) await finish.promise;
        }
        if (aborted || abortNext) {
          abortNext = false;
          return tx.onabort();
        }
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
    pauseAfterPut() {
      holdAfterPut = true;
    },
    queued: queued.promise,
    putSucceeded: putSucceeded.promise,
    release(abort = false) {
      abortNext = abort;
      hold = false;
      holdAfterPut = false;
      finish.resolve();
    },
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

test("aborting a device clear after put preserves the unmigrated basket and pending edit", async (t) => {
  const db = device(t);
  const legacy = JSON.stringify({ items: { iphone: 1 }, saved: ["watch"] });
  db.local.setItem(key, legacy);
  const ticket = stageEdit({ slug: "iphone", delta: 1 })!;
  db.pause();
  const clear = accessDevice(products, "clear");
  const rejected = assert.rejects(clear, /Device update failed/);
  await db.queued;
  const queuedLegacy = db.local.getItem(key);
  const queuedTicket = db.local.getItem(key + ".pending." + ticket);
  db.release(true);
  await rejected;
  assert.equal(db.committed, undefined);
  assert.equal(queuedLegacy, legacy);
  assert.ok(queuedTicket);
  assert.equal(db.local.getItem(key), legacy);
  assert.deepEqual(pendingEdits(), [ticket]);
  const recovered = await accessDevice(products, undefined, pendingEdits());
  assert.deepEqual(restore(recovered!, products), {
    items: { iphone: 2 },
    saved: ["watch"],
  });
});

for (const hasLegacy of [false, true]) {
  test(`device clear preserves the basket when removal is denied with legacy ${hasLegacy ? "present" : "absent"}`, async (t) => {
    const db = device(t);
    const original = JSON.stringify({ items: { watch: 1 }, saved: [] });
    await accessDevice(products, () => original);
    const legacy = hasLegacy
      ? JSON.stringify({ items: { iphone: 1 }, saved: ["watch"] })
      : null;
    if (legacy) db.local.setItem(key, legacy);
    const ticket = stageEdit({ slug: "iphone", delta: 1 })!;
    const remove = db.local.removeItem;
    db.local.removeItem = (name) => {
      if (name === key) throw Error("blocked");
      remove(name);
    };
    await assert.rejects(
      accessDevice(products, "clear"),
      /Device update failed/,
    );
    assert.equal(db.committed, original);
    assert.equal(db.local.getItem(key), legacy);
    assert.deepEqual(pendingEdits(), [ticket]);
    assert.ok(db.local.getItem(key + ".pending." + ticket));
  });
}

test("device clear aborts when legacy removal silently leaves its value", async (t) => {
  const db = device(t);
  const legacy = JSON.stringify({ items: { iphone: 1 }, saved: ["watch"] });
  db.local.setItem(key, legacy);
  const ticket = stageEdit({ slug: "iphone", delta: 1 })!;
  const remove = db.local.removeItem;
  db.local.removeItem = (name) => {
    if (name !== key) remove(name);
  };
  await assert.rejects(accessDevice(products, "clear"), /Device update failed/);
  assert.equal(db.local.getItem(key), legacy);
  assert.ok(db.local.getItem(key + ".pending." + ticket));
  assert.equal(db.committed, undefined);
  db.local.removeItem = remove;
  assert.equal(await accessDevice(products, "clear"), db.committed);
  assert.equal(db.local.getItem(key), null);
});

for (const hasReplacement of [false, true]) {
  test(`abort after put succeeds preserves ${hasReplacement ? "a later replacement" : "the original unmigrated basket"}`, async (t) => {
    const db = device(t);
    const legacy = JSON.stringify({ items: { iphone: 1 }, saved: ["watch"] });
    const replacement = JSON.stringify({ items: { watch: 2 }, saved: [] });
    db.local.setItem(key, legacy);
    const ticket = stageEdit({ slug: "iphone", delta: 1 })!;
    db.pauseAfterPut();
    const clear = accessDevice(products, "clear");
    const rejected = assert.rejects(clear, /Device update failed/);
    await db.putSucceeded;
    const afterPut = db.local.getItem(key);
    if (hasReplacement) db.local.setItem(key, replacement);
    db.release(true);
    await rejected;
    assert.equal(afterPut, null);
    assert.equal(db.committed, undefined);
    assert.equal(db.local.getItem(key), hasReplacement ? replacement : legacy);
    assert.ok(db.local.getItem(key + ".pending." + ticket));
    assert.deepEqual(pendingEdits(), [ticket]);
  });
}

test("basket clear cancels earlier quantities and preserves favorites and edits staged after put", async (t) => {
  const db = device(t);
  const legacy = JSON.stringify({ items: { iphone: 1 }, saved: ["watch"] });
  db.local.setItem(key, legacy);
  const oldQuantity = stageEdit({ slug: "iphone", delta: 1 })!;
  const favorite = stageEdit({ slug: "iphone", saved: true })!;
  db.pause();
  const clear = clearBasketAtRevision(products, legacy);
  await db.queued;
  const lateQuantity = stageEdit({ slug: "watch", delta: 1 })!;
  assert.deepEqual(pendingEdits(), [oldQuantity, favorite, lateQuantity]);
  db.release();
  const { raw, cleared } = await clear;
  assert.equal(cleared, true);
  assert.deepEqual(restore(raw!, products), { items: {}, saved: ["watch"] });
  assert.deepEqual(pendingEdits(), [favorite, lateQuantity]);
  const replay = await accessDevice(products, undefined, [
    oldQuantity,
    favorite,
    lateQuantity,
  ]);
  assert.deepEqual(restore(replay!, products), {
    items: { watch: 1 },
    saved: ["iphone", "watch"],
  });
  assert.deepEqual(pendingEdits(), []);
});

test("basket-only clear preserves pending edits when the write aborts or the revision is stale", async (t) => {
  const db = device(t);
  const expected = JSON.stringify({ items: { iphone: 1 }, saved: ["watch"] });
  db.local.setItem(key, expected);
  const ticket = stageEdit({ slug: "iphone", delta: 1 })!;
  db.pause();
  const clear = clearBasketAtRevision(products, expected);
  const rejected = assert.rejects(clear, /Device update failed/);
  await db.queued;
  db.release(true);
  await rejected;
  assert.deepEqual(await clearBasketAtRevision(products, "{}"), {
    raw: expected,
    cleared: false,
  });
  assert.deepEqual(pendingEdits(), [ticket]);
  const replay = await accessDevice(products, undefined, pendingEdits());
  assert.deepEqual(restore(replay!, products), {
    items: { iphone: 2 },
    saved: ["watch"],
  });
});

for (const mode of ["basket", "device"]) {
  test(
    mode + " clear prevents stale replay even if Web Storage cleanup fails",
    async (t) => {
      const db = device(t);
      const legacy = JSON.stringify({ items: { iphone: 1 }, saved: ["watch"] });
      db.local.setItem(key, legacy);
      const ticket = stageEdit({ slug: "iphone", delta: 1 })!;
      const keyForEdit = key + ".pending." + ticket;
      const remove = db.local.removeItem;
      db.local.removeItem = (name) => {
        if (name === keyForEdit) throw Error("cleanup refused");
        remove(name);
      };
      if (mode === "basket") {
        assert.equal(
          (await clearBasketAtRevision(products, legacy)).raw,
          db.committed,
        );
      } else {
        await assert.rejects(
          accessDevice(products, "clear"),
          /Device cleanup incomplete/,
        );
        assert.equal(db.local.getItem(key), null);
      }
      assert.ok(db.local.getItem(keyForEdit));
      const later = stageEdit({ slug: "charger", delta: 1 })!;
      const updated = await accessDevice(products, undefined, [later]);
      let applied = false;
      const replay = await accessDevice(
        products,
        (raw) => {
          applied = true;
          return raw;
        },
        [ticket],
      );
      assert.equal(applied, false);
      assert.equal(replay, updated);
      assert.deepEqual(restore(replay!, products), {
        items: { charger: 1 },
        saved: mode === "basket" ? ["watch"] : [],
      });
      db.local.removeItem = remove;
      await accessDevice(products, undefined, [ticket]);
      assert.equal(db.local.getItem(keyForEdit), null);
    },
  );
}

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

test("basket-only clear preserves favorites, receipts and independent browser data", async (t) => {
  const db = device(t);
  const pending = "12345678-1234-1234-1234-123456789123";
  const keyForPending = key + ".pending." + pending;
  db.local.setItem(
    keyForPending,
    JSON.stringify({ slug: "watch", saved: true }),
  );
  db.local.setItem("unrelated", "preserve");
  const original = {
    items: { iphone: 1 },
    saved: ["watch"],
    receipts: [pending],
    revision: "first",
  };
  const expected = await accessDevice(products, () => JSON.stringify(original));
  const { raw, cleared } = await clearBasketAtRevision(products, expected!);
  assert.equal(cleared, true);
  assert.equal(db.committed, raw);
  const record = JSON.parse(raw!);
  assert.notEqual(record.revision, original.revision);
  assert.deepEqual(
    { ...record, revision: "first" },
    { ...original, items: {} },
  );
  assert.equal(db.local.getItem("unrelated"), "preserve");
  assert.ok(db.local.getItem(keyForPending));
});

test("basket-only clear rejects a stale confirmation even if quantities match again", async (t) => {
  const db = device(t);
  const old = { items: { iphone: 1 }, saved: ["watch"], revision: "old" };
  const expected = await accessDevice(products, () => JSON.stringify(old));
  for (const items of [{ iphone: 1, watch: 1 }, { iphone: 1 }]) {
    const current = JSON.stringify({
      ...old,
      items,
      revision: crypto.randomUUID(),
    });
    await accessDevice(products, () => current);
    assert.deepEqual(await clearBasketAtRevision(products, expected!), {
      raw: current,
      cleared: false,
    });
    assert.equal(db.committed, current);
  }
});

test("products leave in one step, also those that the list does not have", async (t) => {
  const db = device(t);
  const before = { items: { iphone: 1, watch: 2, "left-the-shop": 3 }, saved: ["watch", "left-the-shop"], revision: "first" };
  await accessDevice(products, () => JSON.stringify(before));
  const read = () => JSON.parse(db.committed!);
  await accessDevice(products, { drop: ["left-the-shop"], saved: false });
  assert.deepEqual({ ...read(), revision: "first" }, { ...before, items: { iphone: 1, watch: 2 } }, "a favourite stays");
  assert.notEqual(read().revision, "first");
  await accessDevice(products, { drop: ["watch", "left-the-shop"], saved: true });
  assert.deepEqual([read().items, read().saved], [{ iphone: 1 }, []]);
});
