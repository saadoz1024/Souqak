import { createWatchlist } from "../../../../../lib/server/lists.ts";
import { localStoredWatchlist, watchlistMember } from "../../../../../lib/server/local-investor-watchlist.ts";
import { failed, refuse } from "../../../../../lib/server/route.ts";

export const runtime = "nodejs";

async function watchlist(request: Request, { params }: { params: Promise<{ business: string }> }) {
  try {
    const service = await localStoredWatchlist(request.headers);
    if (!service) return refuse(404, "missing");
    const { business } = await params;
    return createWatchlist(headers => watchlistMember(service, headers, business), service.origin)(request);
  } catch (error) {
    return failed(error);
  }
}

export { watchlist as GET, watchlist as POST };
