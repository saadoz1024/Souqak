import { createSearches } from "../../../../lib/server/lists.ts";
import { app } from "../../../../lib/server/request.ts";
import { refuse } from "../../../../lib/server/route.ts";

export const runtime = "nodejs";

async function searches(request: Request) {
  const open = await app();
  if (!open) return refuse(404, "missing");
  return createSearches(headers => open.who.person(headers), open.origin)(request);
}

export { searches as GET, searches as POST };
