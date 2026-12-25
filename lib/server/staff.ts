// The work of Souqak's own staff: reviewing applications, and giving and withdrawing staff
// rights. No store can give one of these rights. Server only.
import { createHash } from "node:crypto";
import { staffActions, staffPermits } from "../membership.ts";
import type { Application } from "./applications.ts";
import { normalizeEmail } from "./auth.ts";
import type { App, Staff } from "./request.ts";
import { ask, invalid, isId, isRevision, oneOf, refuse, serve, words, type Result } from "./service.ts";

export type Line = { actor: string; action: string; revision: string | null; note: string | null; at: string };
export type WaitingApplication = Pick<Application, "id" | "kind" | "status" | "sentAt"> & { storeName: string };
type Decided = Pick<Application, "id" | "status" | "revision" | "storeId">;

// What was never sent stays with the person, so staff cannot ask for drafts.
const reviewStates = oneOf(["submitted", "more", "approved", "refused"]);

const moment = (value: unknown): value is string => typeof value === "string"
  && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) && !Number.isNaN(Date.parse(value))
  && new Date(value).toISOString() === value;

/** Oldest first, 50 at a time. `after` and `afterAt` are the id and `sentAt` of the last one of the
 * page before. Holds no personal data. */
export async function listApplications(staff: Staff, status: unknown = "submitted", after?: unknown, afterAt?: unknown):
  Promise<Result<WaitingApplication[]>> {
  if (!staffPermits(staff.granted, "staff.application.read")) return refuse("denied");
  const wanted = reviewStates(status);
  if ("error" in wanted) return invalid({ status: wanted.error });
  if (after !== undefined || afterAt !== undefined) {
    if (!isId(after)) return invalid({ after: after === undefined ? "required" : "invalid" });
    if (!moment(afterAt)) return invalid({ afterAt: afterAt === undefined ? "required" : "invalid" });
  }
  return ask(staff.query, "service_private.list_applications($1,$2::timestamptz,$3)", [wanted.value, afterAt ?? null, after ?? null],
    answer => answer.applications as WaitingApplication[]);
}

/** Every look leaves a line in the history before the data is returned. */
export async function openApplication(staff: Staff, id: unknown):
  Promise<Result<{ application: Application; history: Line[] }>> {
  if (!staffPermits(staff.granted, "staff.application.read")) return refuse("denied");
  if (!isId(id)) return refuse("missing");
  return ask(staff.query, "service_private.open_application($1,NULL)", [id],
    answer => ({ application: answer.application as Application, history: answer.history as Line[] }));
}

/** Identity papers and licences: only for whoever decides. The same line is left. */
export async function openDocument(staff: Staff, id: unknown, file: unknown):
  Promise<Result<{ id: string; name: string; bytes: number }>> {
  if (!staffPermits(staff.granted, "staff.application.review")) return refuse("denied");
  if (!isId(id) || !isId(file)) return refuse("missing");
  return ask(staff.query, "service_private.open_application($1,$2)", [id, file],
    answer => answer.document as { id: string; name: string; bytes: number });
}

/** "ask" for more and "refuse" need a reason, which the person reads. "approve" creates the store,
 * its owner and their rights, once. Nobody decides on their own application. */
export async function decideApplication(staff: Staff, id: unknown, revision: unknown, action: unknown,
  reason?: unknown): Promise<Result<Decided>> {
  if (!staffPermits(staff.granted, "staff.application.review")) return refuse("denied");
  if (!isId(id)) return refuse("missing");
  if (!isRevision(revision)) return invalid({ revision: revision === undefined ? "required" : "invalid" });
  const step = oneOf(["ask", "approve", "refuse"])(action);
  if ("error" in step) return invalid({ action: step.error });
  let why: unknown = null;
  if (action !== "approve") {
    const checked = words(2000, true)(reason);
    if ("error" in checked) return invalid({ reason: checked.error });
    why = checked.value;
  } else if (reason !== undefined) return invalid({ reason: "not_supported" });
  return ask(staff.query, "service_private.decide_application($1,$2::bigint,$3,$4)", [id, revision, action, why],
    answer => answer.application as Decided);
}

export type StaffPerson = { personId: string; active: boolean; permissions: string[]; version: string };
/** `name` is what the person wrote in their profile, null until then. `email` is null for an account that has not signed in
 * since the profile keeps the readable address. */
export type KnownPerson = StaffPerson & { name: string | null; email: string | null };

/** Opening the list leaves a line in the history, because it holds names and addresses. */
export async function listStaff(staff: Staff): Promise<Result<(KnownPerson & { history: Line[] })[]>> {
  if (!staffPermits(staff.granted, "staff.rights.manage")) return refuse("denied");
  return ask(staff.query, "service_private.list_staff()", [], answer => answer.people as (KnownPerson & { history: Line[] })[]);
}

/** The one confirmed account with exactly this email, staff or not, to give it a first right. `value` is null when there is
 * none. Every search leaves a line in the history that says who looked, found or not, and never the address. */
export async function findPerson(staff: Staff, email: unknown): Promise<Result<KnownPerson | null>> {
  if (!staffPermits(staff.granted, "staff.rights.manage")) return refuse("denied");
  const address = typeof email === "string" ? normalizeEmail(email) : "";
  if (!address) return invalid({ email: email === undefined || email === "" ? "required" : "invalid" });
  return ask(staff.query, "service_private.find_person($1)", [createHash("sha256").update(address).digest("hex")],
    answer => answer.person ? { ...answer.person as KnownPerson, email: address } : null);
}

/** What waits, for each list this person may open. A list they may not open has no number. The ledger's comparison is at
 * most an hour old, and `at` says from when it is. */
export type WaitingWork = Partial<Record<"applications" | "listings" | "support" | "disputes" | "withdrawals" | "latePayments", number>
  & { differences: { total: number; at: string } }>;
export async function waitingWork(staff: Staff): Promise<Result<WaitingWork>> {
  return ask(staff.query, "service_private.waiting_work()", [], answer => answer.counts as WaitingWork);
}

/** "give" or "withdraw" one right, or "end" all of a person's rights. Nobody changes their own
 * rights or gives one they do not hold, so one person who may give rights always remains.
 * `version` is the one the page showed for this person, "0" for somebody not listed.
 * `value` is null when the person never was staff. */
export async function changeStaff(staff: Staff, personId: unknown, action: unknown, permission: unknown, version: unknown):
  Promise<Result<StaffPerson | null>> {
  if (!staffPermits(staff.granted, "staff.rights.manage")) return refuse("denied");
  const step = oneOf(["give", "withdraw", "end"])(action);
  if ("error" in step) return invalid({ action: step.error });
  if (action === "end" ? permission !== undefined : typeof permission !== "string" || !staffActions.has(permission))
    return invalid({ permission: action === "end" ? "not_supported" : permission === undefined ? "required" : "invalid" });
  if (version !== "0" && !isRevision(version))
    return invalid({ version: version === undefined ? "required" : "invalid" });
  if (!isId(personId)) return refuse("missing");
  if (personId === staff.accountId) return refuse("own");
  if (action === "give" && !staffPermits(staff.granted, permission as string)) return refuse("beyond");
  return ask(staff.query, "service_private.change_staff($1,$2,$3,$4)", [personId, action, permission ?? null, version],
    answer => answer.person as StaffPerson | null);
}

/** Without `id`: the list. With it: one application, or one of its documents. */
export function staffApplications(app: App | null, request: Request, id?: string, document?: string) {
  return serve(app, request, found => found.who.staff(request.headers), id === undefined ? {
    GET: {
      takes: ["status", "after", "afterAt"],
      run: (staff, input) => listApplications(staff, input.status, input.after, input.afterAt),
    },
  } : document !== undefined ? {
    GET: { run: staff => openDocument(staff, id, document) },
  } : {
    GET: { run: staff => openApplication(staff, id) },
    POST: {
      takes: ["action", "revision", "reason"],
      run: (staff, input) => decideApplication(staff, id, input.revision, input.action, input.reason),
    },
  });
}

/** The address goes in the body, never in the address of the page, which servers write into their logs. */
export function staffSearch(app: App | null, request: Request) {
  return serve(app, request, found => found.who.staff(request.headers), {
    POST: { takes: ["email"], run: (staff, input) => findPerson(staff, input.email) },
  });
}

export function staffPeople(app: App | null, request: Request) {
  return serve(app, request, found => found.who.staff(request.headers), {
    GET: { run: listStaff },
    POST: {
      takes: ["personId", "action", "permission", "version"],
      run: (staff, input) => changeStaff(staff, input.personId, input.action, input.permission, input.version),
    },
  });
}
