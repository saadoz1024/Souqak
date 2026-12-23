import { createStaffMoney } from "../../../../lib/server/ledger.ts";
import { app } from "../../../../lib/server/request.ts";

export const runtime = "nodejs";

async function requests(request: Request) {
  const open = await app();
  if (!open) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return createStaffMoney(open)(request, "requests");
}

export { requests as GET, requests as POST };
