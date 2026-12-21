import assert from "node:assert/strict";
import test from "node:test";
import { createConversationReader } from "../components/conversations/reader.ts";
import {
  filterConversations,
  updateDraft,
} from "../components/conversations/model.ts";
import { localConversationsHost } from "../components/conversations/local-host.ts";

const session = "a".repeat(32);
const generation = "b".repeat(32);
const scoped = { headers: { "X-Conversation-Generation": generation } };
const first = {
  id: "synthetic-thread-one",
  subject: { en: "Sample boxes", ar: "صناديق تجريبية" },
  counterparty: { en: "Sample partner", ar: "شريك تجريبي" },
  unread: true,
  favorite: false,
};
const second = {
  ...first,
  id: "synthetic-thread-two",
  unread: false,
  favorite: true,
};
const message = {
  id: "synthetic-message-one",
  text: { en: "Sample request", ar: "طلب تجريبي" },
  direction: "incoming",
};
const list = (area = "vendor") =>
  Response.json({ area, items: [first, second] }, scoped);
const detail = (area = "vendor", id = first.id) =>
  Response.json({ area, item: { ...first, id, messages: [message] } }, scoped);
const refused = (status: number) => new Response(null, { status });
const status = (instance = session, remaining = "120000") =>
  new Response(null, {
    status: 204,
    headers: {
      "X-Session-Instance": instance,
      "X-Session-Remaining-Ms": remaining,
    },
  });

test("ACC-015 conceals detail during reconnect and appends only a confirmed suffix", async () => {
  const views: string[] = [];
  const next = { ...message, id: "synthetic-message-two" };
  let selection = generation;
  let readCount = 0;
  const reader = createConversationReader("vendor", (view) => views.push(view.kind), async (url, init) => {
    if (url === "/api/dashboard/session") return status();
    const headers = new Headers(init?.headers);
    readCount += 1;
    if (readCount === 1 || readCount === 4) {
      assert.equal(headers.get("X-Conversation-After"), null);
      assert.equal(headers.get("X-Conversation-Generation"), null);
      return Response.json({ area: "vendor", item: { ...first, messages: [message] } }, {
        headers: { "X-Conversation-Generation": selection },
      });
    }
    assert.equal(headers.get("X-Conversation-Generation"), generation);
    assert.equal(headers.get("X-Conversation-After"), readCount === 2 ? message.id : next.id);
    return Response.json({ area: "vendor", item: { ...first, messages: [next] } }, {
      headers: { "X-Conversation-Generation": selection, "X-Conversation-Resumed": "true" },
    });
  });
  const command = { action: "detail", id: first.id } as const;
  try {
    assert.equal((await reader.read(command))?.kind, "detail");
    const refresh = reader.read(command);
    assert.equal(views.at(-1), "checking");
    assert.deepEqual(await refresh, { kind: "detail", item: { ...first, messages: [message, next] } });
    selection = "c".repeat(32);
    assert.deepEqual(await reader.read(command), { kind: "denied" });
    assert.deepEqual(await reader.read(command), { kind: "detail", item: { ...first, messages: [message] } });
  } finally {
    reader.dispose();
  }
});

test("VEN-032 filters only the supplied authorized rows", () => {
  assert.deepEqual(filterConversations([first, second], "unread", ""), [first]);
  assert.deepEqual(filterConversations([first, second], "favorite", ""), [
    second,
  ]);
  assert.deepEqual(filterConversations([first, second], "all", ""), [
    first,
    second,
  ]);
});

test("VEN-033 draft review, edit and cancel preserve text only in memory", () => {
  const opened = updateDraft(null, { action: "open" });
  assert.deepEqual(updateDraft(opened, { action: "review" }), opened);
  const typed = updateDraft(opened, {
    action: "type",
    text: "Synthetic draft",
  });
  const reviewed = updateDraft(typed, { action: "review" });
  assert.deepEqual(reviewed, { phase: "review", text: "Synthetic draft" });
  assert.deepEqual(updateDraft(reviewed, { action: "edit" }), typed);
  assert.equal(updateDraft(reviewed, { action: "cancel" }), null);
});

test("SUP-023 requires passive confirmation and sends only read commands", async () => {
  const calls: Array<{
    url: unknown;
    method?: string;
    body: unknown;
    instance: string | null;
  }> = [];
  const reader = createConversationReader(
    "supplier",
    () => {},
    async (url, init) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({
        url,
        method: init?.method,
        body,
        instance: new Headers(init?.headers).get("X-Session-Instance"),
      });
      assert.equal(init?.cache, "no-store");
      assert.equal(init?.credentials, "same-origin");
      if (!body) return status();
      return body.action === "list" ? list("supplier") : detail("supplier");
    },
  );
  try {
    assert.equal((await reader.read({ action: "list" }))?.kind, "list");
    assert.equal(
      (await reader.read({ action: "detail", id: first.id }))?.kind,
      "detail",
    );
    assert.deepEqual(calls, [
      {
        url: "/api/dashboard/session",
        method: "GET",
        body: null,
        instance: null,
      },
      {
        url: "/api/local-conversations",
        method: "POST",
        body: { action: "list" },
        instance: session,
      },
      {
        url: "/api/dashboard/session",
        method: "GET",
        body: null,
        instance: null,
      },
      {
        url: "/api/local-conversations",
        method: "POST",
        body: { action: "detail", id: first.id },
        instance: session,
      },
    ]);
  } finally {
    reader.dispose();
  }
  for (const response of [
    refused(403),
    status("", "120000"),
    status(session, "0"),
  ]) {
    const denied = createConversationReader(
      "supplier",
      () => {},
      async (url) => {
        assert.equal(url, "/api/dashboard/session");
        return response;
      },
    );
    assert.equal((await denied.read({ action: "list" }))?.kind, "denied");
    denied.dispose();
  }
});

test("INV-015 searches bilingual subject and partner within authorized results, preserving unread flags", () => {
  const other = {
    ...second,
    subject: { en: "Sample fabrics", ar: "أقمشة تجريبية" },
  };
  assert.deepEqual(filterConversations([first, other], "all", " BOXES "), [
    first,
  ]);
  assert.deepEqual(filterConversations([first, other], "all", "اقمشة"), [
    other,
  ]);
  assert.deepEqual(filterConversations([first, other], "unread", "شريك"), [
    first,
  ]);
  assert.deepEqual(filterConversations([first, other], "all", "missing"), []);
  assert.deepEqual(filterConversations([first, other], "all", ""), [
    first,
    other,
  ]);
});

test("INV-016 discards late detail from the old binding after recovery", async () => {
  const states: string[] = [];
  let resolveDetail!: (value: Response) => void;
  let markRequested!: () => void;
  const requested = new Promise<void>((resolve) => {
    markRequested = resolve;
  });
  const pending = new Promise<Response>((resolve) => {
    resolveDetail = resolve;
  });
  let confirmed: string | undefined = session;
  const reader = createConversationReader(
    "investor",
    (next) => states.push(next.kind),
    async (url, init) => {
      if (url === "/api/dashboard/session")
        return confirmed ? status(confirmed) : refused(403);
      if (JSON.parse(String(init?.body)).action === "list") {
        assert.equal(
          new Headers(init?.headers).get("X-Session-Instance"),
          confirmed,
        );
        return confirmed === session
          ? list("investor")
          : Response.json({ area: "investor", items: [second] }, scoped);
      }
      markRequested();
      return pending;
    },
  );
  try {
    await reader.read({ action: "list" });
    const old = reader.read({ action: "detail", id: first.id });
    await requested;
    confirmed = undefined;
    assert.equal((await reader.read({ action: "list" }))?.kind, "denied");
    confirmed = "b".repeat(32);
    assert.deepEqual(await reader.read({ action: "list" }), {
      kind: "list",
      items: [second],
    });
    resolveDetail(detail("investor"));
    assert.equal(await old, undefined);
    assert.deepEqual(states, [
      "checking",
      "list",
      "checking",
      "checking",
      "denied",
      "checking",
      "list",
    ]);
  } finally {
    reader.dispose();
  }
});

test("INV-016 rejects cross-area and wrong-detail responses and handles status safely", async () => {
  const cases = [
    [detail("supplier"), "denied"],
    [detail("investor", second.id), "unavailable"],
    [refused(403), "denied"],
    [refused(404), "unavailable"],
    [refused(400), "failed"],
  ] as const;
  for (const [response, expected] of cases) {
    const reader = createConversationReader(
      "investor",
      () => {},
      async (url) => (url === "/api/dashboard/session" ? status() : response),
    );
    try {
      assert.equal(
        (await reader.read({ action: "detail", id: first.id }))?.kind,
        expected,
      );
    } finally {
      reader.dispose();
    }
  }
});

test("FAC-014 the UI gate permits only the exact opted-in loopback", () => {
  assert.equal(
    localConversationsHost(
      "1",
      "http://127.0.0.1:3142",
      "127.0.0.1:3142",
      false,
    ),
    true,
  );
  assert.equal(
    localConversationsHost(
      "0",
      "http://127.0.0.1:3142",
      "127.0.0.1:3142",
      false,
    ),
    false,
  );
  assert.equal(
    localConversationsHost(
      "1",
      "http://127.0.0.1:3142",
      "localhost:3142",
      false,
    ),
    false,
  );
  assert.equal(
    localConversationsHost(
      "1",
      "https://preview.invalid",
      "preview.invalid",
      false,
    ),
    false,
  );
  assert.equal(
    localConversationsHost(
      "1",
      "http://127.0.0.1:3142",
      "127.0.0.1:3142",
      true,
    ),
    false,
  );
});

test("R07 an initially denied reader can confirm a fresh authorized binding", async () => {
  const calls: unknown[] = [];
  let allowed = false;
  const reader = createConversationReader(
    "vendor",
    () => {},
    async (url) => {
      calls.push(url);
      if (url === "/api/dashboard/session")
        return allowed ? status() : refused(401);
      return Response.json({ area: "vendor", items: [] }, scoped);
    },
  );
  try {
    assert.deepEqual(await reader.read({ action: "list" }), { kind: "denied" });
    assert.deepEqual(calls, ["/api/dashboard/session"]);
    allowed = true;
    assert.deepEqual(await reader.read({ action: "list" }), {
      kind: "list",
      items: [],
    });
    assert.deepEqual(calls, [
      "/api/dashboard/session",
      "/api/dashboard/session",
      "/api/local-conversations",
    ]);
  } finally {
    reader.dispose();
  }
});

test("SUP-023 a rotated instance clears the prior list before a subsequent confirmed read", async () => {
  const published: string[] = [];
  let confirmed = session;
  let reads = 0;
  const reader = createConversationReader(
    "supplier",
    (view) => published.push(view.kind),
    async (url) => {
      if (url === "/api/dashboard/session") return status(confirmed);
      reads++;
      return list("supplier");
    },
  );
  try {
    await reader.read({ action: "list" });
    confirmed = "b".repeat(32);
    assert.deepEqual(await reader.read({ action: "list" }), { kind: "denied" });
    assert.equal(reads, 1);
    assert.deepEqual(published, ["checking", "list", "checking", "denied"]);
    assert.equal((await reader.read({ action: "list" }))?.kind, "list");
    assert.equal(reads, 2);
    assert.deepEqual(published.slice(-2), ["checking", "list"]);
  } finally {
    reader.dispose();
  }
});

test("VEN-032 hiding the page aborts a read and invalidates its response", async () => {
  let resolveResponse!: (value: Response) => void;
  let markRequested!: () => void;
  const requested = new Promise<void>((resolve) => {
    markRequested = resolve;
  });
  const pending = new Promise<Response>((resolve) => {
    resolveResponse = resolve;
  });
  const published: string[] = [];
  let signal: AbortSignal | null | undefined;
  const reader = createConversationReader(
    "vendor",
    (view) => published.push(view.kind),
    async (url, init) => {
      if (url === "/api/dashboard/session") return status();
      signal = init?.signal;
      markRequested();
      return pending;
    },
  );
  try {
    const result = reader.read({ action: "list" });
    await requested;
    reader.hide();
    assert.equal(signal?.aborted, true);
    resolveResponse(list());
    assert.equal(await result, undefined);
    assert.deepEqual(published, ["checking", "checking"]);
  } finally {
    reader.dispose();
  }
});
