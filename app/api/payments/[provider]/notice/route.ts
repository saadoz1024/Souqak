import { readIntegrations } from "../../../../../lib/server/integrations.ts";
import { createPaymentNotices, withPaymentsLogin } from "../../../../../lib/server/payments.ts";

export const runtime = "nodejs";

const answer = createPaymentNotices(async () => withPaymentsLogin(readIntegrations(process.env).payment));

/** A payment company says how a payment ended. The rules are in lib/server/payments.ts. */
export async function POST(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  return answer(request, (await params).provider);
}
