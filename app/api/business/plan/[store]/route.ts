import { createPlans } from "../../../../../lib/server/plans.ts";
import { app } from "../../../../../lib/server/request.ts";

export const runtime = "nodejs";

async function plans(request: Request, { params }: { params: Promise<{ store: string }> }) {
  const open = await app();
  if (!open) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return createPlans(open)(request, (await params).store);
}

export { plans as GET, plans as POST };
