import { createFavoriteSuppliers } from "../../../../../lib/server/lists.ts";
import { app } from "../../../../../lib/server/request.ts";
import { refuse } from "../../../../../lib/server/route.ts";

export const runtime = "nodejs";

async function suppliers(request: Request, { params }: { params: Promise<{ store: string }> }) {
  const open = await app();
  if (!open) return refuse(404, "missing");
  const { store } = await params;
  return createFavoriteSuppliers(headers => open.who.member(headers, store), open.origin)(request);
}

export { suppliers as GET, suppliers as POST };
