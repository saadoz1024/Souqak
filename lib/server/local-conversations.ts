import type {
  ConversationArea,
  ConversationListItem,
  ConversationsDetailResponse,
  ConversationsListResponse,
  ConversationsRequest,
  LocalizedConversationText,
} from "../conversations-contract.ts";
import { createLocalConversationReconnect } from "./local-conversation-reconnect.ts";
import { conversationReplyLimit } from "../conversations-contract.ts";

export type ConversationAuthority = Readonly<{
  principal: string;
  tenant: string;
  role: string;
  instance: string;
  generation: string;
  activeMembership: boolean;
  syntheticConversationRead?: boolean;
  syntheticConversationReply?: boolean;
}>;

type ReadScope = ConversationAuthority & { role: ConversationArea };

// Future adapter: passively resolve a current server-issued identity and its one
// selected scope from the existing session. A synchronous read of current authority
// keeps the final check and response in the same turn. The instance is correlation only.
type ResolveAuthority = (
  request: Request,
) => ConversationAuthority | null;

type LocalGate = {
  flag: string | undefined;
  origin: string | undefined;
  hosted: boolean;
  simulateReplies?: boolean;
};

type SimulateReply = { action: "simulate-reply"; id: string; text: string };

type SyntheticThread = ConversationListItem & {
  tenant: string;
  area: ConversationArea;
  // Only participants allowed to read in this thread's area and tenant.
  participants: readonly string[];
  messages: readonly {
    id: string;
    text: LocalizedConversationText;
    sender: string;
  }[];
};

const threads: readonly SyntheticThread[] = [
  {
    id: "demo-vendor-stock",
    tenant: "synthetic-merchant-a",
    area: "vendor",
    participants: ["synthetic-vendor-a"],
    subject: { ar: "تحديث المخزون", en: "Stock update" },
    counterparty: { ar: "مورّد تجريبي", en: "Demo supplier" },
    unread: true,
    favorite: true,
    messages: [{
      id: "demo-vendor-stock-message-1",
      text: { ar: "المخزون التجريبي جاهز للمراجعة.", en: "Demo stock is ready for review." },
      sender: "synthetic-supplier-a",
    }],
  },
  {
    id: "demo-vendor-delivery",
    tenant: "synthetic-merchant-a",
    area: "vendor",
    participants: ["synthetic-vendor-b"],
    subject: { ar: "موعد التسليم", en: "Delivery schedule" },
    counterparty: { ar: "مورّد تجريبي", en: "Demo supplier" },
    unread: false,
    favorite: false,
    messages: [{
      id: "demo-vendor-delivery-message-1",
      text: { ar: "تمت مراجعة الموعد التجريبي.", en: "The demo schedule was reviewed." },
      sender: "synthetic-vendor-b",
    }],
  },
  {
    id: "demo-vendor-catalog",
    tenant: "synthetic-merchant-b",
    area: "vendor",
    participants: ["synthetic-vendor-a", "synthetic-vendor-c"],
    subject: { ar: "مراجعة الكتالوج", en: "Catalog review" },
    counterparty: { ar: "مورّد تجريبي", en: "Demo supplier" },
    unread: false,
    favorite: true,
    messages: [{
      id: "demo-vendor-catalog-message-1",
      text: { ar: "الكتالوج التجريبي جاهز.", en: "The demo catalog is ready." },
      sender: "synthetic-supplier-b",
    }],
  },
  {
    id: "demo-supplier-quote",
    tenant: "synthetic-merchant-a",
    area: "supplier",
    participants: ["synthetic-supplier-a"],
    subject: { ar: "عرض تجريبي", en: "Demo quote" },
    counterparty: { ar: "تاجر تجريبي", en: "Demo merchant" },
    unread: true,
    favorite: false,
    messages: [{
      id: "demo-supplier-message-1",
      text: { ar: "العرض التجريبي جاهز للمراجعة.", en: "The demo quote is ready for review." },
      sender: "synthetic-vendor-a",
    }],
  },
  {
    id: "demo-investor-update",
    tenant: "synthetic-merchant-a",
    area: "investor",
    participants: ["synthetic-investor-a"],
    subject: { ar: "تحديث تجريبي", en: "Demo update" },
    counterparty: { ar: "تاجر تجريبي", en: "Demo merchant" },
    unread: false,
    favorite: false,
    messages: [
      {
        id: "demo-investor-message-1",
        text: { ar: "هذا تحديث تجريبي.", en: "This is a demo update." },
        sender: "synthetic-vendor-a",
      },
      {
        id: "demo-investor-message-2",
        text: { ar: "شكرًا على التحديث.", en: "Thank you for the update." },
        sender: "synthetic-investor-a",
      },
    ],
  },
];

export function isConversationArea(role: string): role is ConversationArea {
  return role === "vendor" || role === "supplier" || role === "investor";
}

function readScope(authority: ConversationAuthority | null): ReadScope | null {
  if (!authority || authority.activeMembership !== true ||
      authority.syntheticConversationRead !== true ||
      !authority.principal || !authority.tenant || !authority.instance || !authority.generation)
    return null;

  const { role } = authority;
  if (!isConversationArea(role)) return null;
  return { ...authority, role };
}

function summary(thread: SyntheticThread): ConversationListItem {
  const { id, subject, counterparty, unread, favorite } = thread;
  return {
    id,
    subject: { ar: subject.ar, en: subject.en },
    counterparty: { ar: counterparty.ar, en: counterparty.en },
    unread,
    favorite,
  };
}

function canSimulateReply(scope: ReadScope) {
  return (scope.role === "supplier" || scope.role === "investor") &&
    scope.syntheticConversationReply === true;
}

export function readLocalConversations(
  authority: ConversationAuthority,
  input: ConversationsRequest,
): ConversationsListResponse | ConversationsDetailResponse | null {
  const scope = readScope(authority);
  if (!scope) return null;
  const { role: area, principal, tenant } = scope;
  const authorized = threads.filter((thread) =>
    thread.area === area && thread.tenant === tenant && thread.participants.includes(principal),
  );
  if (input.action === "list") return { area, items: authorized.map(summary) };

  const thread = authorized.find(({ id }) => id === input.id);
  if (!thread) return null;
  return {
    area,
    item: {
      ...summary(thread),
      messages: thread.messages.map(({ id, text, sender }) => ({
        id,
        text: { ar: text.ar, en: text.en },
        direction: sender === principal ? "outgoing" : "incoming",
      })),
    },
  };
}

export function localConversationRepliesEnabled(): boolean {
  return process.env.SOUQAK_LOCAL_CONVERSATION_REPLIES === "1" &&
    process.env.SOUQAK_LOCAL_CONVERSATIONS === "1" &&
    process.env.SOUQAK_DATABASE_URL === undefined && process.env.SOUQAK_LOCAL_CATALOG === undefined &&
    process.env.RENDER === undefined && process.env.VERCEL === undefined &&
    process.env.SOUQAK_PREVIEW_MODE === undefined &&
    !Object.hasOwn(globalThis, "souqakGatedOrigin") && !Object.hasOwn(globalThis, "souqakCatalogRead");
}

function environment(): LocalGate {
  return {
    flag: process.env.SOUQAK_LOCAL_CONVERSATIONS,
    origin: process.env.SOUQAK_DASHBOARD_ORIGIN,
    hosted: process.env.RENDER !== undefined || process.env.VERCEL !== undefined ||
      process.env.SOUQAK_PREVIEW_MODE !== undefined || Object.hasOwn(globalThis, "souqakGatedOrigin"),
    simulateReplies: localConversationRepliesEnabled(),
  };
}

export function trustedLocalConversationPost(request: Request, gate = environment()): boolean {
  const { flag, origin, hosted } = gate;
  const match = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})$/.exec(origin ?? "");
  if (request.method !== "POST" || flag !== "1" || hosted || !origin || !match ||
      Number(match[1]) > 65535) return false;

  const host = origin.slice("http://".length);
  const { headers } = request;
  if (headers.get("Origin") !== origin || headers.get("Host") !== host ||
      headers.has("Forwarded")) return false;

  const forwarded = [
    [headers.get("X-Forwarded-Host"), host],
    [headers.get("X-Forwarded-Port"), match[1]],
    [headers.get("X-Forwarded-Proto"), "http"],
    [headers.get("X-Forwarded-For"), "127.0.0.1"],
  ];
  if (forwarded.some(([value, expected]) => value !== null && value !== expected))
    return false;

  const requestOrigin = new URL(request.url).origin;
  // Next can normalize the internal URL to localhost. Both external headers
  // still use the configured literal loopback, with matching Next forwarding.
  return requestOrigin === origin ||
    (requestOrigin === `http://localhost:${match[1]}` &&
      forwarded.every(([value, expected]) => value === expected));
}


function scopeForRequest(resolve: ResolveAuthority, request: Request, instance: string) {
  try {
    const scope = readScope(resolve(request));
    return scope?.instance === instance ? scope : null;
  } catch {
    return null;
  }
}

function sameAuthority(first: ReadScope, current: ReadScope) {
  return first.principal === current.principal && first.tenant === current.tenant &&
    first.role === current.role && first.instance === current.instance &&
    first.generation === current.generation;
}

async function parseInput(request: Request): Promise<ConversationsRequest | SimulateReply | null> {
  const mediaType = request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
  if (mediaType !== "application/json" || new URL(request.url).search) return null;

  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return null;
  }
  if (!input || typeof input !== "object" || Array.isArray(input) || !("action" in input))
    return null;

  const keys = Object.keys(input);
  if (input.action === "list" && keys.length === 1) return { action: "list" };
  if (input.action === "detail" && keys.length === 2 &&
      "id" in input && typeof input.id === "string" && input.id.trim())
    return { action: "detail", id: input.id };
  if (input.action === "simulate-reply" && keys.length === 3 &&
      "id" in input && typeof input.id === "string" && input.id.trim() && input.id.length <= 128 &&
      "text" in input && typeof input.text === "string" && input.text.length <= conversationReplyLimit &&
      input.text.trim())
    return { action: "simulate-reply", id: input.id, text: input.text };
  return null;
}

const headers = { "Cache-Control": "no-store" };
function unavailable(status: 400 | 403 | 404) {
  return Response.json({ error: "unavailable" }, { status, headers });
}

export function createLocalConversationsPost(
  resolve: ResolveAuthority,
  gate = environment,
) {
  return async function post(request: Request): Promise<Response> {
    const instance = request.headers.get("X-Session-Instance");
    const initialGate = gate();
    if (!instance || !trustedLocalConversationPost(request, initialGate)) return unavailable(403);

    const first = scopeForRequest(resolve, request, instance);
    const generation = request.headers.get("X-Conversation-Generation");
    if (!first || (generation !== null && generation !== first.generation)) return unavailable(403);

    const input = await parseInput(request);
    const current = scopeForRequest(resolve, request, instance);
    const activeGate = gate();
    if (!current || !sameAuthority(first, current) || !trustedLocalConversationPost(request, activeGate))
      return unavailable(403);

    if (!input) return unavailable(400);
    const anchor = request.headers.get("X-Conversation-After");
    if (anchor !== null && (!anchor || anchor.length > 128 || generation === null || input.action !== "detail"))
      return unavailable(400);

    const responseHeaders = { ...headers, "X-Conversation-Generation": current.generation };
    if (input.action === "simulate-reply") {
      if (!generation || initialGate.simulateReplies !== true || activeGate.simulateReplies !== true ||
          !canSimulateReply(first) || !canSimulateReply(current)) return unavailable(403);
      if (!readLocalConversations(current, { action: "detail", id: input.id })) return unavailable(404);
      return Response.json({ simulated: true }, { headers: responseHeaders });
    }

    const result = readLocalConversations(current, input);
    if (!result) return unavailable(404);
    if ("item" in result && activeGate.simulateReplies === true && canSimulateReply(current))
      result.item.canSimulateReply = true;

    if (anchor === null || !("item" in result)) return Response.json(result, { headers: responseHeaders });

    const reader = createLocalConversationReconnect({
      enabled: true,
      resolveAuthority: () => trustedLocalConversationPost(request, gate())
        ? scopeForRequest(resolve, request, instance) : null,
      readDetail: (scope) => sameAuthority(current, scope) ? result : null,
    });
    const resumed = await reader.reconnect(result.item.id, anchor);
    const latest = scopeForRequest(resolve, request, instance);
    if (!resumed || !latest || !sameAuthority(current, latest) || !trustedLocalConversationPost(request, gate()))
      return unavailable(403);
    return Response.json({
      area: result.area,
      item: { ...result.item, messages: resumed.messages },
    }, { headers: { ...responseHeaders, "X-Conversation-Resumed": String(resumed.resumed) } });
  };
}
