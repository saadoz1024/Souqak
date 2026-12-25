// The people of a store: staff and users, and the invitations of a signed-in person. The rules are in
// db/migrations/2027-01-02-team-people.sql, which asks for every right again. Server only.
//
// Nothing is sent. The store tells the person, who accepts at /api/account/invitations.
import { createHash } from "node:crypto";
import { permits, privateActions, shopperPermits } from "../membership.ts";
import { normalizeEmail } from "./auth.ts";
import { readPaging } from "./reports.ts";
import { app, type Member, type Person } from "./request.ts";
import { ask, digits, fields, invalid, isId, isRevision, oneOf, optional, refuse, serve, words,
  type Check, type Errors, type Result } from "./service.ts";

export const roles = ["manager", "orders", "products", "support", "accountant", "assistant"] as const;
export type Role = typeof roles[number];
const states = ["active", "inactive", "invited"] as const;

export type TeamPerson = {
  /** Of the place in the team, never of the account. */
  id: string;
  /** Name, email and phone are what the store typed, never the person's own profile. The name is empty and the email
   *  null for members from before staff had a page. The email of the owner is always null. */
  name: string; email: string | null; phone: string | null;
  /** `owner` is given to nobody and changed by nobody. */
  role: Role | "owner";
  permissions: string[];
  /** The permissions differ from those of the role. */
  custom: boolean;
  status: typeof states[number];
  /** Only while the person works here. */
  lastSignInAt: string | null;
  /** Only while invited. */
  expiresAt?: string; expired?: boolean;
  owner: boolean;
  /** The person who is looking. */
  me: boolean;
  revision: string;
};
export type TeamList = {
  people: TeamPerson[]; total: number; page: number; size: number;
  counts: { all: number; active: number; inactive: number; invited: number; custom: number };
  roles: { key: Role; permissions: string[] }[];
  /** Rights that only the owner holds. Nobody can give them, and a person who has one from before cannot use it. */
  ownerOnly: string[];
  may: { invite: boolean; manage: boolean };
};
export type Invitation = { id: string; store: { id: string; name: string }; role: Role; permissions: string[]; expiresAt: string;
  /** Ended by time. Somebody in the store can renew it. */
  expired: boolean };

const may = (member: Member, permission: string) =>
  permits({ userId: member.accountId, merchantId: member.merchantId }, member.memberships, permission, member.merchantId);

const uuid: Check = value => value === undefined || value === "" ? { error: "required" }
  : typeof value === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value) ? { value } : { error: "invalid" };
// A name that somebody can see, without marks that turn the text around it.
const name: Check = value => {
  const read = words(100)(value);
  return "value" in read && (/\p{Bidi_Control}/u.test(read.value as string) || !/[^\s\p{Cf}]/u.test(read.value as string))
    ? { error: "invalid" } : read;
};
const email: Check = value => {
  const read = words(254)(value);
  return "error" in read ? read : normalizeEmail(read.value as string) ? read : { error: "invalid" };
};
// As people here write it, stored as +9665 and eight digits.
const phone = optional(value => {
  const read = digits(/^(?:\+966|00966|0)5[0-9]{8}$/)(value);
  return "error" in read ? read : { value: "+966" + (read.value as string).slice(-9) };
});
const role = oneOf(roles);
/** Rights of this kind of business. Whether the giver holds them is for the database to say. */
const rights: Check = value => !Array.isArray(value) ? { error: value === undefined ? "required" : "invalid" }
  : !value.length ? { error: "required" }
  : value.every(one => typeof one === "string" && privateActions.has(one) && /^(vendor|business)\./.test(one))
    ? { value: [...new Set(value)] } : { error: "invalid" };

export async function listTeam(member: Member, input: Record<string, unknown>): Promise<Result<TeamList>> {
  if (!may(member, "vendor.team.read")) return refuse("denied");
  const given = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined && value !== ""));
  const paging = readPaging(given);
  const search = typeof given.search === "string" ? given.search.trim() : "";
  const errors: Errors = "errors" in paging ? Object.fromEntries(Object.keys(paging.errors).map(key => [key, "invalid"])) : {};
  if (search.length > 100) errors.search = "too_long";
  else if (/[\p{Cc}\p{Cs}\uFFFD]/u.test(search)) errors.search = "invalid";
  if (given.role !== undefined && given.role !== "owner" && !roles.includes(given.role as Role)) errors.role = "invalid";
  if (given.status !== undefined && !states.includes(given.status as TeamPerson["status"])) errors.status = "invalid";
  if (Object.keys(errors).length || "errors" in paging) return invalid(errors);
  // Part of a number, as people write it: with spaces, a hyphen or Arabic digits.
  const number = digits(/^\+?[0-9]{2,15}$/)(search);
  return ask(member.query, "service_private.list_team($1,$2,$3,$4,$5,$6::integer,$7::integer)",
    [member.merchantId, search || null, "value" in number ? number.value : null, given.role ?? null, given.status ?? null,
      paging.page, paging.size],
    ({ outcome: _, ...list }) => list as TeamList);
}

const person = (answer: Record<string, unknown>) => ({ person: answer.person as TeamPerson });

/** `key` belongs to one press of the button, so that a second click adds nobody. */
export async function addPerson(member: Member, input: unknown): Promise<Result<{ person: TeamPerson }>> {
  if (!may(member, "vendor.team.invite")) return refuse("denied");
  const read = fields(input, { key: uuid, name, email, phone, role, status: oneOf(["active", "inactive"]) });
  if (!read) return invalid({ person: "invalid" });
  if ("errors" in read) return invalid(read.errors);
  const { value } = read;
  const key = createHash("sha256").update(normalizeEmail(value.email as string)).digest("hex");
  return ask(member.query, "service_private.add_person($1,$2::uuid,$3,$4,$5,$6,$7,$8)",
    [member.merchantId, value.key, value.name, value.email, key, value.phone ?? null, value.role, value.status], person);
}

const steps = {
  edit: { name, phone, role }, rights: { permissions: rights }, stop: {}, start: {}, renew: {}, remove: {},
} as const;

/** The email cannot be changed: remove the person and add them again. `person` is null after `remove`. */
export async function changePerson(member: Member, id: unknown, input: Record<string, unknown>):
  Promise<Result<{ person: TeamPerson | null }>> {
  const { action, revision, ...rest } = input;
  if (typeof action !== "string" || !Object.hasOwn(steps, action))
    return invalid({ action: action === undefined ? "required" : "invalid" });
  if (!may(member, action === "renew" ? "vendor.team.invite" : "vendor.team.manage")) return refuse("denied");
  const read = fields(rest, steps[action as keyof typeof steps])!;
  const errors: Errors = "errors" in read ? read.errors : {};
  if (!isRevision(revision)) errors.revision = revision === undefined ? "required" : "invalid";
  if (Object.keys(errors).length || "errors" in read) return invalid(errors);
  if (!isId(id)) return refuse("missing");
  return ask(member.query, "service_private.change_person($1,$2,$3,$4::bigint,$5::jsonb)",
    [member.merchantId, id, action, revision, JSON.stringify(read.value)], person);
}

/** Under /api/vendor/team/{store}, with the id of a person for a change of that one. */
export async function teamRoute(request: Request, store: string, id?: string, open = app()): Promise<Response> {
  return serve(await open, request, found => found.who.member(request.headers, store), id !== undefined
    ? { POST: { takes: ["action", "revision", "name", "phone", "role", "permissions"], run: (who, input) => changePerson(who, id, input) } }
    : {
      GET: { takes: ["search", "role", "status", "page", "size"], run: listTeam },
      POST: { takes: ["key", "name", "email", "phone", "role", "status"], run: addPerson },
    });
}

// ---------------------------------------------------------------- The invited person

const own = "shopper.invitation.own";

/** Only those for the address that this account has confirmed. The ended ones come last. */
export async function listInvitations(who: Person): Promise<Result<{ invitations: Invitation[] }>> {
  if (!shopperPermits(who.accountId, own)) return refuse("denied");
  return ask(who.query, "service_private.own_invitations()", [],
    answer => ({ invitations: answer.invitations as Invitation[] }));
}

/** `expired` also when the giver may no longer give these rights: somebody in the store has to renew it. */
export async function acceptInvitation(who: Person, id: unknown):
  Promise<Result<{ store: string; status: "active" | "inactive" }>> {
  if (!shopperPermits(who.accountId, own)) return refuse("denied");
  if (!isId(id)) return id === undefined ? invalid({ id: "required" }) : refuse("missing");
  return ask(who.query, "service_private.accept_invitation($1)", [id],
    answer => ({ store: answer.store as string, status: answer.status as "active" | "inactive" }));
}

/** Under /api/account/invitations. */
export async function invitationsRoute(request: Request, open = app()): Promise<Response> {
  return serve(await open, request, found => found.who.person(request.headers), {
    GET: { run: listInvitations },
    POST: {
      takes: ["action", "id"],
      run: async (who, { action, id }) => action === "accept" ? acceptInvitation(who, id)
        : invalid({ action: action === undefined ? "required" : "invalid" }),
    },
  });
}
