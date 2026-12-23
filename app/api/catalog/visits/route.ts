import { accounts } from "../../../../lib/server/request.ts";
import { createVisitLimit, createVisitRoute } from "../../../../lib/server/visits.ts";

export const runtime = "nodejs";

// One memory for the process, because Next can load this file twice.
const shared = globalThis as typeof globalThis & { souqakVisits?: ReturnType<typeof createVisitLimit> };
const counts = shared.souqakVisits ??= createVisitLimit();

export async function POST(request: Request) {
  const open = await accounts();
  if (!open) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return createVisitRoute(async headers => ({
    query: (await open.who.person(headers))?.query ?? open.guest,
    address: open.address(headers),
  }), open.origin, counts)(request);
}
