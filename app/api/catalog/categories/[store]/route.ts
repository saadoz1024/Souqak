import { createPublicOptions } from "../../../../../lib/server/product-options.ts";
import { app } from "../../../../../lib/server/request.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ store: string }> }) {
  const open = await app();
  if (!open) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return createPublicOptions(open.guest, open.origin)(request, "categories", (await params).store);
}
