import { createFavoriteProducts } from "../../../../../lib/server/lists.ts";
import { app } from "../../../../../lib/server/request.ts";
import { refuse } from "../../../../../lib/server/route.ts";

export const runtime = "nodejs";

async function products(request: Request, { params }: { params: Promise<{ store: string }> }) {
  const open = await app();
  if (!open) return refuse(404, "missing");
  const { store } = await params;
  return createFavoriteProducts(headers => open.who.member(headers, store), open.origin)(request);
}

export { products as GET, products as POST };
