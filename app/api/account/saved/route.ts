import { createSavedProducts } from "../../../../lib/server/lists.ts";
import { app } from "../../../../lib/server/request.ts";
import { refuse } from "../../../../lib/server/route.ts";

export const runtime = "nodejs";

async function saved(request: Request) {
  const open = await app();
  if (!open) return refuse(404, "missing");
  return createSavedProducts(headers => open.who.person(headers), open.origin)(request);
}

export { saved as GET, saved as POST };
