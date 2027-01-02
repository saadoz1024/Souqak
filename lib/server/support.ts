// Support cases and disputes. Support is between one side and Souqak. A dispute is about one
// store's part of an order: the customer, the store and the decision of Souqak's staff. No money
// moves here. Files are uploaded first (piece 7, purpose `case-attachment`) and named by id with the
// message. Server only.
import { permits, shopperPermits, staffPermits } from "../membership.ts";
import type { App, Member, Person, Staff } from "./request.ts";
import { ask, invalid, isId, isRevision, oneOf, refuse, serve, words, type Result } from "./service.ts";

export const topics = ["shipping", "orders", "account", "technical", "returns", "payment"] as const;
export type Kind = "support" | "dispute";

export type Message = { id: string; side: "customer" | "business" | "staff"; words: string; files: unknown[]; at: string };
export type Summary = {
  id: string; topic: string; storeId: string | null; orderId: string | null; openedAt: string;
  /** Since when a customer or a store waits for Souqak, null after an answer. */
  waitingSince: string | null;
  /** Null while the case is open. */
  outcome: string | null;
};
export type Case = Summary & {
  kind: Kind; revision: string; decision: { words: string; at: string } | null; messages: Message[];
};
export type StaffCase = Case & {
  assignee: string | null;
  history: {
    action: string; actor: string; revision: string; note: string | null; at: string;
    assignee?: string; files?: string[];
  }[];
};

/** A person asks for themselves, or a member for their store. */
type Side = Person | Member;

const kind = (value: unknown): value is Kind => value === "support" || value === "dispute";
const isKey = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const store = (who: Side) => "merchantId" in who ? who.merchantId : null;

function may(who: Side, wanted: Kind, writes: boolean) {
  return "merchantId" in who
    ? permits({ userId: who.accountId, merchantId: who.merchantId }, who.memberships,
      `business.${wanted}.${writes ? "write" : "read"}`, who.merchantId)
    : shopperPermits(who.accountId, `shopper.${wanted}.own`);
}

/** The words, files and key of one message. A double click sends the same key, and one message. */
function message(text: unknown, key: unknown, files: unknown = []) {
  const checked = words(5000, true)(text);
  if ("error" in checked) return invalid({ words: checked.error });
  if (!Array.isArray(files) || files.length > 5 || new Set(files).size !== files.length || !files.every(isId))
    return invalid({ files: "invalid" });
  return isKey(key) ? { ok: true as const, words: checked.value, key: key.toLowerCase(), files: JSON.stringify(files) }
    : invalid({ key: key === undefined ? "required" : "invalid" });
}

const picked = (answer: Record<string, unknown>) => answer.case as Case;

export type Opening = {
  topic?: unknown; words?: unknown; files?: unknown; key?: unknown; orderId?: unknown; storeId?: unknown;
};

/** A dispute names the order. A customer also names the store whose part it is about. */
export async function openCase(who: Side, wanted: unknown, input: Opening): Promise<Result<Case>> {
  if (!kind(wanted)) return refuse("missing");
  if (!may(who, wanted, true)) return refuse("denied");
  const topic = oneOf(topics)(input.topic);
  if ("error" in topic) return invalid({ topic: topic.error });
  const sent = message(input.words, input.key, input.files);
  if (!sent.ok) return sent;
  let order: string | null = null, orderStore: string | null = null;
  const dispute = wanted === "dispute", customer = store(who) === null;
  if (dispute) {
    if (typeof input.orderId !== "string" || !/^ord-[0-9]{6}-[0-9a-z]{8}$/i.test(input.orderId))
      return invalid({ orderId: input.orderId === undefined ? "required" : "invalid" });
    order = input.orderId.toLowerCase();
  } else if (input.orderId !== undefined) return invalid({ orderId: "not_supported" });
  if (dispute && customer) {
    if (!isId(input.storeId)) return invalid({ storeId: input.storeId === undefined ? "required" : "invalid" });
    orderStore = input.storeId;
  } else if (input.storeId !== undefined) return invalid({ storeId: "not_supported" });
  return ask(who.query, "service_private.open_case($1,$2,$3,$4,$5,$6::uuid,$7,$8::jsonb)",
    [wanted, store(who), topic.value, order, orderStore, sent.key, sent.words, sent.files], picked);
}

/** Newest first, 50 at a time. `after` is the last one of the page before. */
export async function listCases(who: Side, wanted: unknown, after?: unknown): Promise<Result<Summary[]>> {
  if (!kind(wanted)) return refuse("missing");
  if (!may(who, wanted, false)) return refuse("denied");
  if (after !== undefined && !isId(after)) return invalid({ after: "invalid" });
  return ask(who.query, "service_private.own_cases($1,$2,$3)", [wanted, store(who), after ?? null],
    answer => answer.cases as Summary[]);
}

export async function readCase(who: Side, wanted: unknown, id: unknown): Promise<Result<Case>> {
  if (!kind(wanted) || !isId(id)) return refuse("missing");
  if (!may(who, wanted, false)) return refuse("denied");
  return ask(who.query, "service_private.read_case($1,$2,$3)", [wanted, store(who), id], picked);
}

/** One more message on an open case. */
export async function writeCase(who: Side, wanted: unknown, id: unknown, text: unknown, key: unknown, files?: unknown):
  Promise<Result<Case>> {
  if (!kind(wanted) || !isId(id)) return refuse("missing");
  if (!may(who, wanted, true)) return refuse("denied");
  const sent = message(text, key, files);
  if (!sent.ok) return sent;
  return ask(who.query, "service_private.write_case($1,$2,$3,$4::uuid,$5,$6::jsonb)",
    [wanted, store(who), id, sent.key, sent.words, sent.files], picked);
}

// ---------------------------------------------------------------- Souqak's staff

const answerRight = { support: "staff.support.answer", dispute: "staff.dispute.decide" } as const;
const outcomes = { support: ["solved"], dispute: ["customer", "business", "shared"] } as const;

export type StaffSummary = Summary & { revision: string; assignee: string | null };
export type Changed = Pick<StaffSummary, "id" | "revision" | "outcome" | "assignee">;

/** Oldest first, 50 at a time, without anybody's words. */
export async function listStaffCases(staff: Staff, wanted: unknown, closed: unknown = "false", after?: unknown):
  Promise<Result<StaffSummary[]>> {
  if (!kind(wanted)) return refuse("missing");
  if (!staffPermits(staff.granted, `staff.${wanted}.read`)) return refuse("denied");
  if (closed !== "true" && closed !== "false") return invalid({ closed: "invalid" });
  if (after !== undefined && !isId(after)) return invalid({ after: "invalid" });
  return ask(staff.query, "service_private.list_cases($1,$2,$3)", [wanted, closed === "true", after ?? null],
    answer => answer.cases as StaffSummary[]);
}

/** Only for whoever the case is assigned to. Every look leaves a line. */
export async function openStaffCase(staff: Staff, wanted: unknown, id: unknown): Promise<Result<StaffCase>> {
  if (!kind(wanted) || !isId(id)) return refuse("missing");
  if (!staffPermits(staff.granted, answerRight[wanted])) return refuse("denied");
  return ask(staff.query, "service_private.open_assigned_case($1,$2)", [wanted, id],
    answer => answer.case as StaffCase);
}

export async function answerCase(staff: Staff, wanted: unknown, id: unknown, text: unknown, key: unknown, files?: unknown):
  Promise<Result<Case>> {
  if (!kind(wanted) || !isId(id)) return refuse("missing");
  if (!staffPermits(staff.granted, answerRight[wanted])) return refuse("denied");
  const sent = message(text, key, files);
  if (!sent.ok) return sent;
  return ask(staff.query, "service_private.answer_case($1,$2,$3::uuid,$4,$5::jsonb)",
    [wanted, id, sent.key, sent.words, sent.files], picked);
}

export type Change = { action?: unknown; revision?: unknown; personId?: unknown; words?: unknown; files?: unknown };

/** "take" an unassigned case, "assign" it to somebody with a reason, "reopen" a dispute with a reason,
 * "escalate" a return dispute with evidence, or close it: "solved" for support; "customer",
 * "business" or "shared" for a dispute. Both sides read the closing decision.
 * `revision` is the version the staff member saw. */
export async function changeCase(staff: Staff, wanted: unknown, id: unknown, input: Change): Promise<Result<Changed>> {
  if (!kind(wanted) || !isId(id)) return refuse("missing");
  const step = oneOf(["take", "assign", ...wanted === "dispute" ? ["reopen", "escalate"] : [], ...outcomes[wanted]])(input.action);
  if ("error" in step) return invalid({ action: step.error });
  const action = step.value as string;
  const escalate = action === "escalate";
  const right = escalate ? "staff.dispute.escalate"
    : action === "assign" || action === "reopen" ? `staff.${wanted}.assign` : answerRight[wanted];
  if (!staffPermits(staff.granted, right)) return refuse("denied");
  if (escalate && !staffPermits(staff.granted, answerRight.dispute)) return refuse("denied");
  if (!isRevision(input.revision)) return invalid({ revision: input.revision === undefined ? "required" : "invalid" });
  let person: string | null = null, why: unknown = null;
  if (action === "assign" || escalate) {
    if (!isId(input.personId)) return invalid({ personId: input.personId === undefined ? "required" : "invalid" });
    person = input.personId;
  } else if (input.personId !== undefined) return invalid({ personId: "not_supported" });
  if (action !== "take") {
    const checked = words(2000, true)(input.words);
    if ("error" in checked) return invalid({ words: checked.error });
    why = checked.value;
  } else if (input.words !== undefined) return invalid({ words: "not_supported" });
  if (escalate) {
    const files = input.files;
    if (files === undefined || Array.isArray(files) && files.length === 0) return invalid({ files: "required" });
    if (!Array.isArray(files) || files.length > 5 || new Set(files).size !== files.length || !files.every(isId))
      return invalid({ files: "invalid" });
    return ask(staff.query, "service_private.escalate_return_dispute($1,$2::bigint,$3,$4,$5::jsonb)",
      [id, input.revision, person, why, JSON.stringify(files)], answer => answer.case as Changed);
  }
  if ("files" in input) return invalid({ files: "not_supported" });
  return ask(staff.query, "service_private.change_case($1,$2,$3::bigint,$4,$5,$6)",
    [wanted, id, input.revision, action, person, why], answer => answer.case as Changed);
}

// ---------------------------------------------------------------- Routes

/** Without `id`: the list, or a new case. With it: one case, or a new message. */
function sideRoute<A extends Side>(app: App | null, request: Request, who: (app: App) => Promise<A | null>,
  wanted: string, id?: string) {
  return serve(app, request, who, id === undefined ? {
    GET: { takes: ["after"], run: (actor, input) => listCases(actor, wanted, input.after) },
    POST: {
      takes: ["topic", "words", "files", "key", "orderId", "storeId"],
      run: (actor, input) => openCase(actor, wanted, input),
    },
  } : {
    GET: { run: actor => readCase(actor, wanted, id) },
    POST: {
      takes: ["words", "files", "key"],
      run: (actor, input) => writeCase(actor, wanted, id, input.words, input.key, input.files),
    },
  });
}

export function customerCases(app: App | null, request: Request, wanted: string, id?: string) {
  return sideRoute(app, request, found => found.who.person(request.headers), wanted, id);
}

export function businessCases(app: App | null, request: Request, business: string, wanted: string, id?: string) {
  return sideRoute(app, request, found => found.who.member(request.headers, business), wanted, id);
}

/** With `id` a POST carries either a message (`words`, `key`) or a change (`action`, `revision`). */
export function staffCases(app: App | null, request: Request, wanted: string, id?: string) {
  return serve(app, request, found => found.who.staff(request.headers), id === undefined ? {
    GET: { takes: ["closed", "after"], run: (staff, input) => listStaffCases(staff, wanted, input.closed, input.after) },
  } : {
    GET: { run: staff => openStaffCase(staff, wanted, id) },
    POST: {
      takes: ["action", "revision", "personId", "words", "files", "key"],
      run: async (staff, input): Promise<Result<unknown>> => {
        if (input.action === undefined && input.revision === undefined)
          return answerCase(staff, wanted, id, input.words, input.key, input.files);
        const extra = ["files", "key"].filter(name => name in input && (name !== "files" || input.action !== "escalate"));
        return extra.length ? invalid(Object.fromEntries(extra.map(name => [name, "not_supported" as const])))
          : changeCase(staff, wanted, id, input);
      },
    },
  });
}
