import type {
  ConversationArea,
  ConversationDetailItem,
  ConversationListItem,
  ConversationsRequest,
} from "../../lib/conversations-contract.ts";

export type ConversationView =
  | { kind: "checking" | "denied" | "unavailable" | "failed" }
  | { kind: "list"; items: ConversationListItem[] }
  | { kind: "detail"; item: ConversationDetailItem };

const maxLifetime = 4 * 60 * 60 * 1000;

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function localized(value: unknown) {
  return (
    object(value) &&
    typeof value.ar === "string" &&
    typeof value.en === "string"
  );
}

function listItem(value: unknown): value is ConversationListItem {
  return (
    object(value) &&
    typeof value.id === "string" &&
    value.id.length > 0 &&
    localized(value.subject) &&
    localized(value.counterparty) &&
    typeof value.unread === "boolean" &&
    typeof value.favorite === "boolean"
  );
}

function detailItem(value: unknown): value is ConversationDetailItem {
  if (!object(value)) return false;
  const { messages } = value;
  return (
    listItem(value) &&
    Array.isArray(messages) &&
    messages.every(
      (message) =>
        object(message) &&
        typeof message.id === "string" &&
        localized(message.text) &&
        (message.direction === "incoming" || message.direction === "outgoing"),
    )
  );
}

export function createConversationReader(
  area: ConversationArea,
  publish: (view: ConversationView) => void,
  fetcher: typeof fetch = fetch,
) {
  let current: AbortController | undefined;
  let instance: string | undefined;
  let deadline = Infinity;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  function hide() {
    current?.abort();
    current = undefined;
    if (!closed) publish({ kind: "checking" });
  }

  function clearBinding() {
    current?.abort();
    current = undefined;
    clearTimeout(expiry);
    expiry = undefined;
    instance = undefined;
    deadline = Infinity;
  }

  function dispose() {
    closed = true;
    clearBinding();
  }

  function deny(): ConversationView {
    clearBinding();
    const view = { kind: "denied" } as const;
    publish(view);
    return view;
  }

  async function read(
    command: ConversationsRequest,
  ): Promise<ConversationView | undefined> {
    if (closed) return;
    if (Date.now() >= deadline) return deny();
    hide();
    const request = new AbortController();
    current = request;
    const valid = () => current === request && !closed;
    const finish = (view: ConversationView) => {
      if (!valid()) return;
      if (Date.now() >= deadline || view.kind === "denied") return deny();
      publish(view);
      return view;
    };
    const started = Date.now();
    const options: RequestInit = {
      cache: "no-store",
      credentials: "same-origin",
      redirect: "error",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),
    };

    try {
      const status = await fetcher("/api/dashboard/session", {
        ...options,
        method: "GET",
      });
      if (!valid()) return;
      const confirmed = status.headers.get("X-Session-Instance");
      const remaining = Number(status.headers.get("X-Session-Remaining-Ms"));
      if (
        status.status !== 204 ||
        !confirmed ||
        !/^[a-f0-9]{32}$/.test(confirmed) ||
        (instance !== undefined && confirmed !== instance) ||
        !Number.isSafeInteger(remaining) ||
        remaining <= 0 ||
        remaining > maxLifetime
      )
        return deny();

      instance = confirmed;
      deadline = Math.min(deadline, started + remaining);
      if (Date.now() >= deadline) return deny();
      clearTimeout(expiry);
      expiry = setTimeout(deny, deadline - Date.now());

      const response = await fetcher("/api/local-conversations", {
        ...options,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Session-Instance": confirmed,
        },
        body: JSON.stringify(
          command.action === "list"
            ? { action: "list" }
            : { action: "detail", id: command.id },
        ),
      });
      if (!valid()) return;
      if (response.status === 403) return deny();
      if (response.status === 404) return finish({ kind: "unavailable" });
      if (response.status !== 200) return finish({ kind: "failed" });

      const data: unknown = await response.json();
      if (!valid()) return;
      if (!object(data)) return finish({ kind: "failed" });
      if (data.area !== area) return deny();
      if (command.action === "detail") {
        if (!detailItem(data.item)) return finish({ kind: "failed" });
        return finish(
          data.item.id === command.id
            ? { kind: "detail", item: data.item }
            : { kind: "unavailable" },
        );
      }
      if (
        !Array.isArray(data.items) ||
        !data.items.every(listItem) ||
        new Set(data.items.map(({ id }) => id)).size !== data.items.length
      ) {
        return finish({ kind: "failed" });
      }
      return finish({ kind: "list", items: data.items });
    } catch {
      return finish({ kind: "failed" });
    } finally {
      if (current === request) current = undefined;
    }
  }

  return { read, hide, dispose };
}
