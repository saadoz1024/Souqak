import { createFavoriteFactories } from "../../../../../lib/server/lists.ts";
import { app } from "../../../../../lib/server/request.ts";
import { refuse } from "../../../../../lib/server/route.ts";

export const runtime = "nodejs";

async function factories(request: Request, { params }: { params: Promise<{ store: string }> }) {
  const open = await app();
  if (!open) return refuse(404, "missing");
  const { store } = await params;
  return createFavoriteFactories(headers => open.who.member(headers, store), open.origin)(request);
}

export { factories as GET, factories as POST };
