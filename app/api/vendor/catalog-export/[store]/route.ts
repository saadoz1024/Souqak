import { app } from "../../../../../lib/server/request.ts";
import { createVendorProductExport } from "../../../../../lib/server/vendor-product-export.ts";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ store: string }> }) {
  const open = await app();
  if (!open) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return createVendorProductExport(open.who.member, open.origin)(request, (await params).store);
}
