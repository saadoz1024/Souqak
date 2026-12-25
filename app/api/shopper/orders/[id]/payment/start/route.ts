import { readIntegrations } from "../../../../../../../lib/server/integrations.ts";
import { closed } from "../../../../../../../lib/server/orders.ts";
import { createPaymentStart, withPaymentsLogin } from "../../../../../../../lib/server/payments.ts";
import { app } from "../../../../../../../lib/server/request.ts";

export const runtime = "nodejs";

/** Where the shopper pays for an own order: { url }, null when there was nothing to pay. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const site = await app();
  if (!site) return closed();
  const start = createPaymentStart(headers => site.who.person(headers), site.origin,
    async () => withPaymentsLogin(readIntegrations(process.env).payment));
  return start(request, (await params).id);
}
