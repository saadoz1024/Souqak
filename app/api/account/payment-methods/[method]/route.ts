import { createPaymentMethods, paymentCompany } from "../../../../../lib/server/payment-methods.ts";
import { app } from "../../../../../lib/server/request.ts";
import { refuse } from "../../../../../lib/server/route.ts";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ method: string }> }) {
  const open = await app();
  if (!open) return refuse(404, "missing");
  return createPaymentMethods(headers => open.who.person(headers), open.origin, await paymentCompany()).one(request, (await params).method);
}
