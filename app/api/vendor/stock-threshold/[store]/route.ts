import { app } from "../../../../../lib/server/request.ts";
import { refuse } from "../../../../../lib/server/route.ts";
import { createVendorThreshold } from "../../../../../lib/server/vendor-stock.ts";

export const runtime = "nodejs";

async function threshold(request: Request, { params }: { params: Promise<{ store: string }> }) {
  const open = await app();
  if (!open) return refuse(404, "missing");
  const { store } = await params;
  return createVendorThreshold(headers => open.who.member(headers, store), open.origin)(request);
}

export { threshold as GET, threshold as POST };
