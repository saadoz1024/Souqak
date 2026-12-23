import { createWatchlist } from "../../../../../lib/server/lists.ts";
import { app } from "../../../../../lib/server/request.ts";
import { refuse } from "../../../../../lib/server/route.ts";

export const runtime = "nodejs";

async function watchlist(request: Request, { params }: { params: Promise<{ store: string }> }) {
  const open = await app();
  if (!open) return refuse(404, "missing");
  const { store } = await params;
  return createWatchlist(headers => open.who.member(headers, store), open.origin)(request);
}

export { watchlist as GET, watchlist as POST };
