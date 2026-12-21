import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { Command } from "../components/dashboards/contract.ts";

const read = { action: "factory.request.read", id: "r1" };
const attachment = {
  action: "factory.attachment.read",
  id: "f1",
  parentId: "r1",
};
const mutation = { action: "vendor.catalog.publish", id: "p1" };
const record = { id: "r1", status: "open" };
const firstInstance = "a".repeat(32);

function sessionReply(instance = firstInstance) {
  return new Response(null, {
    status: 204,
    headers: {
      "X-Session-Instance": instance,
      "X-Session-Remaining-Ms": "60000",
    },
  });
}

type DashboardFetch = (
  command: Command,
  init: RequestInit,
) => Response | Promise<Response>;

async function setup(
  t: TestContext,
  respond: DashboardFetch,
  respondSession: (init: RequestInit) => Response | Promise<Response> = () =>
    sessionReply(),
) {
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url === "/api/dashboard/session") return respondSession(init);
    assert.equal(url, "/api/dashboard");
    return respond(JSON.parse(String(init.body)), init);
  });
  const url = new URL("../components/dashboards/session.ts", import.meta.url);
  url.searchParams.set("test", t.name);
  const session: typeof import("../components/dashboards/session.ts") =
    await import(url.href);
  return session;
}

test("a pre-aborted read never starts a session or sends a command", async (t) => {
  let calls = 0;
  const { run } = await setup(
    t,
    () => {
      calls++;
      return Response.json(record);
    },
    () => {
      calls++;
      return sessionReply();
    },
  );
  assert.equal(await run(read, AbortSignal.abort()), null);
  assert.equal(calls, 0);
});

test("cancelling during shared session opening leaves the other read running", async (t) => {
  const opening = Promise.withResolvers<Response>();
  const calls: Command[] = [];
  let opens = 0;
  const { run } = await setup(
    t,
    (command) => {
      calls.push(command);
      return Response.json({ id: command.id });
    },
    () => {
      opens++;
      return opening.promise;
    },
  );
  const controller = new AbortController();
  const old = run(read, controller.signal);
  const current = run(attachment);
  controller.abort();
  opening.resolve(sessionReply());
  assert.equal(await old, null);
  assert.deepEqual(await current, { id: "f1" });
  assert.equal(opens, 1);
  assert.deepEqual(calls, [attachment]);
});

test("a superseded child 403 leaves the current session active", async (t) => {
  const started = Promise.withResolvers<void>();
  const reply = Promise.withResolvers<Response>();
  const calls: Command[] = [];
  const { run, sessionState } = await setup(t, (command) => {
    calls.push(command);
    if (command.action === attachment.action) {
      started.resolve();
      return reply.promise;
    }
    return Response.json(record);
  });
  const controller = new AbortController();
  const old = run(attachment, controller.signal);
  await started.promise;
  controller.abort();
  assert.deepEqual(await run(read), record);
  reply.resolve(new Response(null, { status: 403 }));
  assert.equal(await old, null);
  const witness = await fetch("/api/dashboard/session", { cache: "no-store" });
  assert.equal(witness.status, 204);
  assert.equal(witness.headers.get("X-Session-Instance"), firstInstance);
  assert.equal(sessionState(), "active");
  assert.deepEqual(calls, [attachment, read]);
});

test("a cancelled late 200 is discarded before its body is parsed", async (t) => {
  const started = Promise.withResolvers<void>();
  const reply = Promise.withResolvers<Response>();
  const { run } = await setup(t, () => {
    started.resolve();
    return reply.promise;
  });
  const controller = new AbortController();
  const pending = run(read, controller.signal);
  await started.promise;
  controller.abort();
  reply.resolve(new Response("invalid JSON"));
  assert.equal(await pending, null);
});

test("a read cancelled during body parsing cannot deliver its late result", async (t) => {
  const parsing = Promise.withResolvers<void>();
  const body = Promise.withResolvers<unknown>();
  const response = Response.json(record);
  t.mock.method(response, "json", () => {
    parsing.resolve();
    return body.promise;
  });
  const { run, sessionState } = await setup(t, () => response);
  const controller = new AbortController();
  const pending = run(read, controller.signal);
  await parsing.promise;
  controller.abort();
  body.resolve(record);
  assert.equal(await pending, null);
  assert.equal(sessionState(), "active");
});

test("cancellation reaches fetch and its rejection resolves to null", async (t) => {
  const started = Promise.withResolvers<AbortSignal | null | undefined>();
  const reply = Promise.withResolvers<Response>();
  const { run, sessionState } = await setup(t, (_, init) => {
    started.resolve(init.signal);
    init.signal?.addEventListener("abort", () =>
      reply.reject(init.signal?.reason),
    );
    return reply.promise;
  });
  const controller = new AbortController();
  const pending = run(read, controller.signal);
  assert.equal(await started.promise, controller.signal);
  controller.abort();
  assert.equal(await pending, null);
  assert.equal(sessionState(), "active");
});

test("unrelated concurrent reads can both deliver results", async (t) => {
  const started = Promise.withResolvers<void>();
  const reply = Promise.withResolvers<Response>();
  const { run } = await setup(t, (command) => {
    if (command.action === read.action) {
      started.resolve();
      return reply.promise;
    }
    return Response.json({ id: "f1" });
  });
  const slow = run(read, new AbortController().signal);
  await started.promise;
  assert.deepEqual(await run(attachment, new AbortController().signal), {
    id: "f1",
  });
  reply.resolve(Response.json(record));
  assert.deepEqual(await slow, record);
});

for (const marked of [false, true]) {
  test(`a current 403 blocks the session with ${marked ? "an active" : "no"} signal`, async (t) => {
    const { run, sessionState } = await setup(
      t,
      () => new Response(null, { status: 403 }),
    );
    assert.equal(
      await run(read, marked ? new AbortController().signal : undefined),
      null,
    );
    assert.equal(sessionState(), "blocked");
  });
}

test("expiry takes precedence when a cancelled read settles", async (t) => {
  let now = 1;
  t.mock.method(Date, "now", () => now);
  const started = Promise.withResolvers<void>();
  const reply = Promise.withResolvers<Response>();
  const { run, sessionState } = await setup(t, () => {
    started.resolve();
    return reply.promise;
  });
  const controller = new AbortController();
  const pending = run(read, controller.signal);
  await started.promise;
  now += 60_000;
  controller.abort();
  reply.resolve(Response.json(record));
  assert.equal(await pending, null);
  assert.equal(sessionState(), "blocked");
});

test("a passive session mismatch still blocks with a cancelled read pending", async (t) => {
  const events = Object.assign(new EventTarget(), {
    setInterval,
    clearInterval,
  });
  const windowDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    "window",
  );
  const documentDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    "document",
  );
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: events,
  });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: new EventTarget(),
  });
  t.after(() => {
    if (windowDescriptor)
      Object.defineProperty(globalThis, "window", windowDescriptor);
    else Reflect.deleteProperty(globalThis, "window");
    if (documentDescriptor)
      Object.defineProperty(globalThis, "document", documentDescriptor);
    else Reflect.deleteProperty(globalThis, "document");
  });
  const started = Promise.withResolvers<void>();
  const reply = Promise.withResolvers<Response>();
  const { run, watchSession, sessionState } = await setup(
    t,
    () => {
      started.resolve();
      return reply.promise;
    },
    (init) =>
      sessionReply(init.method === "POST" ? firstInstance : "b".repeat(32)),
  );
  const stop = watchSession(() => {});
  try {
    const controller = new AbortController();
    const pending = run(read, controller.signal);
    await started.promise;
    controller.abort();
    events.dispatchEvent(
      Object.assign(new Event("pageshow"), { persisted: true }),
    );
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(sessionState(), "blocked");
    reply.resolve(Response.json(record));
    assert.equal(await pending, null);
  } finally {
    stop();
  }
});

test("a current Supplier document denial still checks its parent and blocks", async (t) => {
  const calls: Command[] = [];
  const document = {
    action: "supplier.document.read",
    id: "d1",
    parentId: "o1",
  };
  const { run, sessionState } = await setup(t, (command) => {
    calls.push(command);
    return command.action === document.action
      ? new Response(null, { status: 403 })
      : Response.json({ id: "o1" });
  });
  assert.equal(await run(document), null);
  assert.equal(sessionState(), "blocked");
  assert.deepEqual(calls, [
    document,
    { action: "supplier.order.read", id: "o1" },
  ]);
});

test("a write failure propagates once even if the caller supplies an aborted signal", async (t) => {
  const calls: Command[] = [];
  const failure = new Error("synthetic network failure");
  const { run, sessionState } = await setup(t, (command, init) => {
    calls.push(command);
    assert.equal(init.signal, undefined);
    throw failure;
  });
  await assert.rejects(run(mutation, AbortSignal.abort()), failure);
  assert.deepEqual(calls, [mutation]);
  assert.equal(sessionState(), "active");
});

test("a write denial still blocks without replay", async (t) => {
  const calls: Command[] = [];
  const { run, sessionState } = await setup(t, (command) => {
    calls.push(command);
    return new Response(null, { status: 403 });
  });
  assert.equal(await run(mutation, AbortSignal.abort()), null);
  assert.equal(sessionState(), "blocked");
  assert.equal(await run(mutation), null);
  assert.deepEqual(calls, [mutation]);
});

test("Supplier directory binds to the confirmed instance and resumes only after restart", async (t) => {
  const nextInstance = "b".repeat(32);
  const directory = { illustrative: true, items: [] };
  const staleReplies = [
    Promise.withResolvers<Response>(),
    Promise.withResolvers<Response>(),
  ];
  const outstanding = Promise.withResolvers<void>();
  let opens = 0;
  let reads = 0;
  const { readFactories, restartSession, run, sessionState } = await setup(
    t,
    (command, init) => {
      const headers = new Headers(init.headers);
      if (command.action === mutation.action) {
        assert.deepEqual(command, mutation);
        assert.equal(headers.get("X-Session-Instance"), nextInstance);
        return Response.json({ id: mutation.id, published: true });
      }
      assert.deepEqual(command, { action: "supplier.factories.read" });
      assert.equal(init.method, "POST");
      assert.equal(init.cache, "no-store");
      assert.equal(headers.get("X-Session-Instance"), opens === 1 ? firstInstance : nextInstance);
      const index = reads++;
      if (index === 1) outstanding.resolve();
      if (index === 2) return new Response(null, { status: 403 });
      return staleReplies[index]?.promise ?? Response.json(directory);
    },
    () => sessionReply(++opens === 1 ? firstInstance : nextInstance),
  );

  const oldResults = [readFactories(), readFactories()];
  await outstanding.promise;
  assert.equal(await readFactories(), null);
  assert.equal(sessionState(), "blocked");
  assert.equal(await readFactories(), null);
  assert.equal(opens, 1);
  assert.equal(reads, 3);

  restartSession();
  assert.deepEqual(await readFactories(), directory);
  staleReplies[0].resolve(Response.json(directory));
  staleReplies[1].resolve(new Response(null, { status: 403 }));
  assert.deepEqual(await Promise.all(oldResults), [null, null]);
  assert.equal(sessionState(), "active");
  assert.equal(opens, 2);
  assert.equal(reads, 4);
  assert.deepEqual(await run(mutation), { id: mutation.id, published: true });
});
