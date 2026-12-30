// The stored conversations of an investor business, from /api/account and /api/messages, in the shape that the
// conversations page shows. The server and the database decide every access. This file only refuses earlier:
// without exactly one investor business that may read messages, no message route is asked.
import type {
  ConversationDetailItem,
  ConversationListItem,
  ConversationMessage,
  LocalizedConversationText,
} from "../../lib/conversations-contract.ts";
import type { Conversation, Label, List, Message, Page } from "../../lib/server/messages.ts";
import type { ConversationView } from "./reader.ts";

type ListFilter = "all" | "unread" | "favorite";
type ListPage = { find: string; show: ListFilter; before?: string; next: string | null };

export type InvestorRequest =
  | { action: "list"; find?: string; show?: ListFilter; before?: string }
  | { action: "detail"; id: string; before?: number };

type InvestorSummary = ConversationListItem & { preview?: string; unreadCount?: number };
type InvestorDetail = Omit<ConversationDetailItem, "messages"> & {
  messages: (ConversationMessage & { at?: string })[];
};

export type InvestorView =
  | Exclude<ConversationView, { kind: "list" | "detail" }>
  /** `next` goes back as `before` for the following page. */
  | { kind: "list"; items: InvestorSummary[]; next: string | null; counts?: List["counts"] }
  /** `more`: older messages exist, before the first number shown. */
  | { kind: "detail"; item: InvestorDetail; more: boolean }
  | { kind: "invalidSearch" };

type Scope = { accountId: string; business: string };
type Refusal = { kind: "denied" | "unavailable" | "failed" | "invalidSearch" };
type Fields = Record<string, unknown>;

// lib/server/request.ts refuses the request when somebody else has signed in since.
const accountHeader = "X-Souqak-Account";
const readRight = "business.message.read";

const fallback = {
  subject: { ar: "محادثة", en: "Conversation" },
  person: { ar: "عميل", en: "Customer" },
  business: { ar: "منشأة", en: "Business" },
};

const object = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const count = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const label = (value: unknown): value is Label | null => value === null || (object(value) &&
  [value.ar, value.en].every(word => word === null || typeof word === "string"));
const unique = (values: unknown[]) => new Set(values).size === values.length;

function isConversation(value: unknown): value is Conversation {
  return object(value) && text(value.id) && object(value.subject) && label(value.subject.title) &&
    object(value.counterparty) && label(value.counterparty.name) &&
    (value.counterparty.kind === "person" || value.counterparty.kind === "business") &&
    count(value.unread) && typeof value.favorite === "boolean";
}

function isList(value: unknown): value is List {
  return object(value) && Array.isArray(value.conversations) && value.conversations.every(isConversation) &&
    unique(value.conversations.map(({ id }) => id)) && (value.next === null || text(value.next));
}

function isMessage(value: unknown): value is Message {
  return object(value) && count(value.number) && typeof value.text === "string" && Array.isArray(value.files) &&
    (value.direction === "incoming" || value.direction === "outgoing");
}

function isPage(value: unknown): value is Page {
  return object(value) && isConversation(value.conversation) && typeof value.more === "boolean" &&
    Array.isArray(value.messages) && value.messages.every(isMessage) &&
    unique(value.messages.map(({ number }) => number));
}

function shown(name: Label | null, instead: LocalizedConversationText): LocalizedConversationText {
  return { ar: name?.ar || name?.en || instead.ar, en: name?.en || name?.ar || instead.en };
}

function listItem({ id, subject, counterparty, unread, favorite, last }: Conversation, display: boolean): InvestorSummary {
  return {
    id, favorite, unread: unread > 0,
    ...(display && { unreadCount: unread, preview: typeof last?.text === "string" ? last.text : undefined }),
    subject: shown(subject.title, fallback.subject),
    counterparty: shown(counterparty.name, fallback[counterparty.kind]),
  };
}

function message({ number, text, files, direction, at }: Message, display: boolean) {
  // The page has no place for files yet, so it says that they are there instead of hiding them.
  const words = (attached: string) => [text, files.length ? `${attached}: ${files.length}` : ""].filter(Boolean).join("\n");
  return { id: String(number), direction, ...(display && typeof at === "string" && { at }), text: { ar: words("المرفقات"), en: words("Attachments") } };
}

/** The one investor business of this account that may read messages. None or several: no guess. */
function scopeOf(account: unknown): Scope | null {
  if (!object(account) || !text(account.accountId) || !Array.isArray(account.businesses)) return null;
  const business = investorMessagingBusiness(account.businesses);
  return business === undefined ? null : { accountId: account.accountId, business };
}

export function investorMessagingBusiness(businesses: unknown): string | undefined {
  if (!Array.isArray(businesses)) return;
  const mine = businesses.filter(business => object(business) && text(business.id) &&
    business.active === true && Array.isArray(business.permissions) && business.permissions.includes(readRight) &&
    business.permissions.some(right => typeof right === "string" && right.startsWith("investor.")));
  return mine.length === 1 ? mine[0].id : undefined;
}

function refusal(status: number, body: unknown): Refusal {
  const error = object(body) ? body.error : undefined;
  if (status === 400 && object(body) && error === "invalid" &&
      object(body.fields) && body.fields.find === "invalid") return { kind: "invalidSearch" };
  if (status === 401 || status === 403 || (status === 409 && error === "other_account")) return { kind: "denied" };
  // No such conversation, no database, or a server where messages are switched off.
  if (status === 404 || (status === 503 && error === "messages_closed")) return { kind: "unavailable" };
  return { kind: "failed" };
}

/** The same `read`, `hide` and `dispose` as createConversationReader. Only the newest `read` is published. */
export function createInvestorConversationReader(
  publish: (view: InvestorView) => void,
  fetcher: typeof fetch = fetch,
  display = false,
) {
  let current: AbortController | undefined;
  let scope: Scope | undefined;
  let listPage: ListPage | undefined;
  let closed = false;

  function hide() {
    current?.abort();
    current = undefined;
    if (!closed) publish({ kind: "checking" });
  }

  function dispose() {
    closed = true;
    current?.abort();
    current = undefined;
    scope = undefined;
    listPage = undefined;
  }

  async function read(command: InvestorRequest, retain = false): Promise<InvestorView | undefined> {
    if (closed) return;
    if (retain) current?.abort();
    else hide();
    const request = new AbortController();
    current = request;
    const valid = () => current === request && !closed;
    const find = command.action === "list" ? command.find ?? "" : "";
    const show = command.action === "list" ? command.show ?? "all" : "all";
    // Only this reader's current or next page can be requested with these search terms and filter.
    const cursor = command.action === "list" ? command.before : undefined;
    const before = cursor && listPage?.find === find && listPage.show === show &&
      (listPage.before === cursor || listPage.next === cursor) ? cursor : undefined;
    if (command.action === "list" && !before) listPage = undefined;

    async function ask(path: string, asker?: Scope, change?: object): Promise<{ value: unknown } | Refusal> {
      const headers = new Headers(asker && { [accountHeader]: asker.accountId });
      if (change) headers.set("Content-Type", "application/json");
      const response = await fetcher(path, {
        method: change ? "PATCH" : "GET", headers, body: change && JSON.stringify(change),
        cache: "no-store", credentials: "same-origin", redirect: "error",
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),
      });
      const body: unknown = await response.json().catch(() => null);
      if (response.status !== 200) return refusal(response.status, body);
      return object(body) && "result" in body ? { value: body.result } : { kind: "failed" };
    }

    async function load(): Promise<InvestorView> {
      // Memberships may change while the page is open, including when a second fund becomes eligible.
      const account = await ask("/api/account");
      if ("kind" in account) return account;
      const asker = scopeOf(account.value);
      if (!asker || (scope && (scope.accountId !== asker.accountId || scope.business !== asker.business))) {
        return { kind: "denied" };
      }
      if (!valid()) return { kind: "failed" };
      scope = asker;
      const query = new URLSearchParams({ business: asker.business });
      if (command.action === "list") {
        if (before) query.set("before", before);
        if (find.trim()) query.set("find", find);
        if (command.show) query.set("show", command.show);
        const answer = await ask(`/api/messages?${query}`, asker);
        if ("kind" in answer) return answer;
        if (!isList(answer.value)) return { kind: "failed" };
        const { conversations, next, counts } = answer.value;
        return { kind: "list", items: conversations.map(item => listItem(item, display)), next,
          ...(display && object(counts) && [counts.all, counts.unread, counts.favorite, counts.messages].every(count) && { counts }),
        };
      }

      if (command.before !== undefined) query.set("before", String(command.before));
      const address = `/api/messages/${encodeURIComponent(command.id)}`;
      const answer = await ask(`${address}?${query}`, asker);
      if ("kind" in answer) return answer;
      if (!isPage(answer.value) || answer.value.conversation.id !== command.id) return { kind: "failed" };
      const { conversation, messages, more } = answer.value;
      const item = { ...listItem(conversation, false), messages: messages.map(entry => message(entry, display)) };
      const last = messages.at(-1)?.number;
      // Saved for this person only, up to what is shown here. A message that arrives now stays unread.
      if (item.unread && last !== undefined && command.before === undefined && valid()) {
        const marked = await ask(`${address}?${new URLSearchParams({ business: asker.business })}`, asker, { read: last })
          .catch((): Refusal => ({ kind: "failed" }));
        if (!("kind" in marked)) item.unread = false;
        // Access to the thread can end between the two requests.
        else if (marked.kind === "denied" || marked.kind === "unavailable") return marked;
      }
      return { kind: "detail", item, more };
    }

    const view = await load().catch((): InvestorView => ({ kind: "failed" }));
    if (!valid()) return;
    current = undefined;
    if (view.kind === "denied") {
      scope = undefined;
      listPage = undefined;
    }
    if (view.kind === "list") listPage = { find, show, before, next: view.next };
    publish(view);
    return view;
  }

  return { read, hide, dispose };
}
