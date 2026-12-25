import { createPaymentMethods, paymentCompany } from "../../../../lib/server/payment-methods.ts";
import { app } from "../../../../lib/server/request.ts";
import { refuse } from "../../../../lib/server/route.ts";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const open = await app();
  if (!open) return refuse(404, "missing");
  return createPaymentMethods(headers => open.who.person(headers), open.origin, await paymentCompany()).list(request);
}
