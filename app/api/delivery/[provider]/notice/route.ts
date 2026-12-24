import { takeNotice } from "../../../../../lib/server/delivery.ts";
import { readIntegrations } from "../../../../../lib/server/integrations.ts";
import { app } from "../../../../../lib/server/request.ts";
import { failed, refuse } from "../../../../../lib/server/route.ts";
import type { ShippingCompany } from "../../../../../lib/server/shipping.ts";

export const runtime = "nodejs";

// The settings do not change while the app runs.
let delivery: ShippingCompany | undefined;

// For the delivery company, not for a page: no session, the signature of the notice counts.
export async function POST(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  try {
    const running = await app();
    if (!running) return refuse(404, "missing");
    delivery ??= readIntegrations(process.env).delivery;
    return await takeNotice(request, (await params).provider, delivery, running.guest);
  } catch (error) {
    return failed(error);
  }
}
