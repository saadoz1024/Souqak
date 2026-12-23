// "Number sold" and the counting of openings, for everybody. Server only.
// A visit counter holds no person, address or device. To limit one caller, the server keeps the
// addresses of the last hour in its own memory only, and never writes them anywhere.
// Both stay closed until SOUQAK_PUBLIC_SALES is on. Then nothing is kept in memory either.
import { closed } from "./access-switches.ts";
import type { Query } from "./db.ts";
import { call, invalid, refuse, unexpected, type Result } from "./own-records.ts";
import { readSearch } from "./reports.ts";
import { answer, failed, readJson, refuse as reply, send, stop } from "./route.ts";

export type Sold = Record<string, number>;
export type Kind = "product" | "store";

const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const isSlug = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 128 && slug.test(value);

/** How often one caller counts one page, and how many pages in all, within an hour. */
export const visitLimit = { samePageMs: 30 * 60_000, windowMs: 60 * 60_000, perWindow: 120, callers: 10_000 };

export function createVisitLimit(now: () => number = Date.now, limit = visitLimit) {
  const callers = new Map<string, { since: number; count: number; pages: Map<string, number> }>();
  /** True when this opening counts. */
  return function counts(caller: string, page: string): boolean {
    const at = now();
    let seen = callers.get(caller);
    if (!seen || at - seen.since >= limit.windowMs) {
      // A full memory is emptied: too many callers may only make the count less exact.
      if (callers.size >= limit.callers) callers.clear();
      seen = { since: at, count: 0, pages: new Map() };
      callers.set(caller, seen);
    }
    const last = seen.pages.get(page);
    if (seen.count >= limit.perWindow || (last !== undefined && at - last < limit.samePageMs)) return false;
    seen.count++;
    seen.pages.set(page, at);
    return true;
  };
}

/** Numbers sold of these products. A product that is not in an open shop is not in the answer. */
export async function unitsSold(query: Query, slugs: unknown): Promise<Result<Sold>> {
  const off = closed("sales");
  if (off) return off;
  if (!Array.isArray(slugs) || !slugs.every(isSlug)) return invalid({ slugs: "invalid" });
  if (slugs.length > 100) return invalid({ slugs: "too_long" });
  if (!slugs.length) return { ok: true, value: {} };
  return call(query, "SELECT souqak.units_sold($1) AS answer", [slugs], found => found.sold as Sold);
}

export async function countVisit(query: Query, kind: unknown, name: unknown): Promise<Result<null>> {
  const off = closed("sales");
  if (off) return off;
  if (kind !== "product" && kind !== "store") return invalid({ kind: "invalid" });
  if (!isSlug(name)) return refuse("missing");
  return call(query, "SELECT souqak.count_visit($1,$2) AS answer", [kind, name], () => null);
}

/** `?slugs=one,two`. */
export function createSoldRoute(query: Query, origin: string) {
  return async function sold(request: Request) {
    const stopped = stop(request, origin, ["GET"]);
    if (stopped) return stopped;
    try {
      const read = readSearch(new URL(request.url).searchParams, ["slugs"]);
      if ("errors" in read) return send(invalid(read.errors));
      const slugs = read.values.slugs?.split(",") ?? [];
      return send(await unitsSold(query, slugs));
    } catch (error) {
      return failed(error);
    }
  };
}

type Visitor = {
  /** The signed-in person, so that a member of the store is not counted. Null for a guest. */
  query: Query;
  /** The network address, or undefined when the server cannot tell. */
  address: string | undefined;
};

/** `{ kind: "product" or "store", name }`, where name is the slug of the product or the store's handle.
 * The answer is the same whether the opening was counted or not. */
export function createVisitRoute(resolve: (headers: Headers) => Promise<Visitor>, origin: string,
  counts: ReturnType<typeof createVisitLimit>) {
  return async function visit(request: Request) {
    const stopped = stop(request, origin, ["POST"]);
    if (stopped) return stopped;
    const off = closed("sales");
    if (off) return send(off);
    try {
      const input = await readJson(request, 1024);
      if (input instanceof Response) return input;
      if (unexpected(input, ["kind", "name"]).length || (input.kind !== "product" && input.kind !== "store")
        || !isSlug(input.name)) return reply(400, "invalid");
      const visitor = await resolve(request.headers);
      // Callers that cannot be told apart share one limit.
      if (!counts(visitor.address ?? "unknown", input.kind + " " + input.name)) return answer(null);
      return send(await countVisit(visitor.query, input.kind, input.name));
    } catch (error) {
      return failed(error);
    }
  };
}
