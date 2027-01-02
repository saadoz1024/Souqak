import { isStaffReviewPermission, type StaffReview, type StaffReviewPermission } from "../vendor-staff-review.ts";
import type { SessionResolver } from "./auth.ts";
import { createTeamRepository } from "./team-repository.ts";

const sessionHeader = "x-souqak-handover-session";
const idFormat = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;

export function createVendorStaffReview(
  pool: Parameters<typeof createTeamRepository>[0],
  auth: SessionResolver,
  stores: readonly string[],
  accounts: ReadonlySet<string>,
  origin: string,
) {
  const teams = new Map(stores.map(store => [store, createTeamRepository(pool, auth, store, Date.now, () => false)]));

  function identity(headers: Pick<Headers, "get">) {
    const session = headers.get(sessionHeader);
    const principal = session && auth.resolve(session);
    return session && principal && accounts.has(principal.accountId) ? session : null;
  }

  return {
    async read(headers: Pick<Headers, "get">, store: string): Promise<StaffReview | null> {
      const session = identity(headers);
      const team = teams.get(store);
      const review = session && team && await team.readOwnerReview(session);
      if (!review) return null;
      return {
        revision: review.revision,
        permissions: review.permissions.filter(isStaffReviewPermission),
        people: review.people.filter(person => accounts.has(person.id)).map(person => ({
          ...person,
          editable: person.editable && person.permissions.every(isStaffReviewPermission),
          permissions: person.permissions.filter(isStaffReviewPermission),
        })),
      };
    },
    async write(request: Request, store: string): Promise<number> {
      const session = identity(request.headers);
      if (!session) return 401;
      const team = teams.get(store);
      if (!team || request.headers.get("origin") !== origin) return 403;
      if (request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") return 415;
      const length = Number(request.headers.get("content-length"));
      if (!Number.isInteger(length) || length < 1 || length > 1024) return 400;
      const input: unknown = await request.json().catch(() => null);
      if (!input || typeof input !== "object" || Array.isArray(input)
        || !("target" in input) || typeof input.target !== "string" || !idFormat.test(input.target)
        || !("revision" in input) || typeof input.revision !== "string" || !/^\d{1,19}$/.test(input.revision)
        || !("action" in input) || (input.action !== "change" && input.action !== "remove")) return 400;
      let permissions: StaffReviewPermission[] | undefined;
      if (input.action === "change") {
        const proposed = "permissions" in input && input.permissions;
        if (Object.keys(input).length !== 4 || !Array.isArray(proposed)
          || proposed.length < 1 || !proposed.every(isStaffReviewPermission)
          || new Set(proposed).size !== proposed.length) return 400;
        permissions = proposed;
      } else if (Object.keys(input).length !== 3) return 400;
      const review = await team.readOwnerReview(session);
      if (!review) return 403;
      const target = review.people.find(person => person.id === input.target && accounts.has(person.id));
      if (!target?.editable || !target.permissions.every(isStaffReviewPermission)) return 403;
      if (review.revision !== input.revision) return 409;
      if (!permissions) {
        return await team.removeForOwnerReview(input.revision, session, input.target) ? 204 : 409;
      }
      if (!permissions.every(permission => review.permissions.includes(permission))) return 403;
      return await team.changeForOwnerReview(input.revision, session, input.target, permissions) ? 204 : 409;
    },
  };
}

export function vendorStaffReview() {
  return (globalThis as typeof globalThis & {
    readonly souqakVendorStaffReview?: ReturnType<typeof createVendorStaffReview>;
  }).souqakVendorStaffReview;
}
