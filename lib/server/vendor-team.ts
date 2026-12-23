// The door to the people of a store. The database functions behind it do not exist yet (shape agreed with Backend
// on 23 December 2026), so in the real app `teamSource()` is null: the page says that it is not available, and the
// routes answer 404. The local runner sets a sample. Server only.
import type { TeamAddress, TeamList, TeamPerson } from "../vendor-team.ts";
import { serve } from "./coupons-reviews-http.ts";
import type { Member } from "./request.ts";
import { app } from "./request.ts";
import { refuse, type Result } from "./route.ts";

/** Each function checks the permission itself. */
export type TeamSource = Readonly<{
  list(member: Member, input: Partial<Omit<TeamAddress, "view">>): Promise<Result<TeamList>>;
  add(member: Member, input: Record<string, unknown>): Promise<Result<{ person: TeamPerson }>>;
  change(member: Member, person: string, input: Record<string, unknown>): Promise<Result<{ person: TeamPerson | null }>>;
}>;

export const teamSource = () => (globalThis as typeof globalThis & { souqakVendorTeam?: TeamSource }).souqakVendorTeam ?? null;

/** Without `person` the list and a new person, with it a change of that one. */
export async function teamRoute(request: Request, store: string, person?: string): Promise<Response> {
  const open = await app(), source = teamSource();
  if (!open || !source) return refuse(404, "missing");
  return serve(request, open.origin, person === undefined ? ["GET", "POST"] : ["POST"], headers => open.who.member(headers, store),
    (member, input) => person !== undefined ? source.change(member, person, input) : request.method === "GET" ? source.list(member, input) : source.add(member, input),
    { created: person === undefined });
}
