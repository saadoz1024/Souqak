import { createStaffMoney } from "../../../../../lib/server/ledger.ts";
import { app } from "../../../../../lib/server/request.ts";

export const runtime = "nodejs";

async function late(request: Request) {
  const open = await app();
  if (!open) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return createStaffMoney(open)(request, "late");
}

export { late as GET, late as POST };
