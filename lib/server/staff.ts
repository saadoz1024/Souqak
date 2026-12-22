// The work of Souqak's own staff: reviewing applications, and giving and withdrawing staff
// rights. No store can give one of these rights. Server only.
import { staffActions, staffPermits } from "../membership.ts";
import type { Application } from "./applications.ts";
import type { Query } from "./db.ts";
import type { App, Staff } from "./request.ts";
import { ask, invalid, isId, isRevision, oneOf, refuse, serve, words, type Result } from "./service.ts";

/** For `Staff.granted`. Empty for everyone who is not active staff. */
export async function staffRights(query: Query): Promise<string[]> {
  const { rows } = await query("SELECT service_private.own_staff_rights() AS granted");
  return rows[0].granted as string[];
}

export type Line = { actor: string; action: string; revision: string | null; note: string | null; at: string };
export type WaitingApplication = Pick<Application, "id" | "kind" | "status" | "sentAt"> & { storeName: string };
type Decided = Pick<Application, "id" | "status" | "revision" | "storeId">;

// What was never sent stays with the person, so staff cannot ask for drafts.
const reviewStates = oneOf(["submitted", "more", "approved", "refused"]);

/** Oldest first, 50 at a time. `after` is the last one of the page before. Holds no personal data. */
export async function listApplications(staff: Staff, status: unknown = "submitted", after?: unknown):
  Promise<Result<WaitingApplication[]>> {
  if (!staffPermits(staff.granted, "staff.application.read")) return refuse("denied");
  const wanted = reviewStates(status);
  if ("error" in wanted) return invalid({ status: wanted.error });
  if (after !== undefined && !isId(after)) return invalid({ after: "invalid" });
  return ask(staff.query, "list_applications($1,$2)", [wanted.value, after ?? null],
    answer => answer.applications as WaitingApplication[]);
}

/** Every look leaves a line in the history before the data is returned. */
export async function openApplication(staff: Staff, id: unknown):
  Promise<Result<{ application: Application; history: Line[] }>> {
  if (!staffPermits(staff.granted, "staff.application.read")) return refuse("denied");
  if (!isId(id)) return refuse("missing");
  return ask(staff.query, "open_application($1,NULL)", [id],
    answer => ({ application: answer.application as Application, history: answer.history as Line[] }));
}

/** Identity papers and licences: only for whoever decides. The same line is left. */
export async function openDocument(staff: Staff, id: unknown, file: unknown):
  Promise<Result<{ id: string; name: string; bytes: number }>> {
  if (!staffPermits(staff.granted, "staff.application.review")) return refuse("denied");
  if (!isId(id) || !isId(file)) return refuse("missing");
  return ask(staff.query, "open_application($1,$2)", [id, file],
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
  return ask(staff.query, "decide_application($1,$2::bigint,$3,$4)", [id, revision, action, why],
    answer => answer.application as Decided);
}

export type StaffPerson = { personId: string; active: boolean; permissions: string[] };

export async function listStaff(staff: Staff): Promise<Result<(StaffPerson & { history: Line[] })[]>> {
  if (!staffPermits(staff.granted, "staff.rights.manage")) return refuse("denied");
  return ask(staff.query, "list_staff()", [], answer => answer.people as (StaffPerson & { history: Line[] })[]);
}

/** "give" or "withdraw" one right, or "end" all of a person's rights. Nobody changes their own
 * rights or gives one they do not hold, so one person who may give rights always remains.
 * `value` is null when the person never was staff. */
export async function changeStaff(staff: Staff, personId: unknown, action: unknown, permission?: unknown):
  Promise<Result<StaffPerson | null>> {
  if (!staffPermits(staff.granted, "staff.rights.manage")) return refuse("denied");
  const step = oneOf(["give", "withdraw", "end"])(action);
  if ("error" in step) return invalid({ action: step.error });
  if (action === "end" ? permission !== undefined : typeof permission !== "string" || !staffActions.has(permission))
    return invalid({ permission: action === "end" ? "not_supported" : permission === undefined ? "required" : "invalid" });
  if (!isId(personId)) return refuse("missing");
  if (personId === staff.accountId) return refuse("own");
  if (action === "give" && !staffPermits(staff.granted, permission as string)) return refuse("beyond");
  return ask(staff.query, "change_staff($1,$2,$3)", [personId, action, permission ?? null],
    answer => answer.person as StaffPerson | null);
}

/** Without `id`: the list. With it: one application, or one of its documents. */
export function staffApplications(app: App | null, request: Request, id?: string, document?: string) {
  return serve(app, request, found => found.who.staff(request.headers), id === undefined ? {
    GET: { takes: ["status", "after"], run: (staff, input) => listApplications(staff, input.status, input.after) },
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

export function staffPeople(app: App | null, request: Request) {
  return serve(app, request, found => found.who.staff(request.headers), {
    GET: { run: listStaff },
    POST: {
      takes: ["personId", "action", "permission"],
      run: (staff, input) => changeStaff(staff, input.personId, input.action, input.permission),
    },
  });
}
