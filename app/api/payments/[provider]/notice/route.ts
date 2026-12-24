import { readIntegrations } from "../../../../../lib/server/integrations.ts";
import { createPaymentNotices, paymentsDatabase } from "../../../../../lib/server/payments.ts";
import { refuse } from "../../../../../lib/server/route.ts";

export const runtime = "nodejs";

/** A payment company says how a payment ended. The rules are in lib/server/payments.ts. */
export async function POST(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { payment } = readIntegrations(process.env);
  const database = payment && await paymentsDatabase();
  if (!payment || !database) return refuse(404, "missing");
  return createPaymentNotices(payment, database)(request, (await params).provider);
}
