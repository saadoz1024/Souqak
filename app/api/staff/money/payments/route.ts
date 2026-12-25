import { createPaymentTroubles } from "../../../../../lib/server/payment-troubles.ts";
import { app } from "../../../../../lib/server/request.ts";

export const runtime = "nodejs";

async function payments(request: Request) {
  const open = await app();
  if (!open) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return createPaymentTroubles(open)(request);
}

export { payments as GET, payments as POST };
