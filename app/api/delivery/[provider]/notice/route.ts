import { appDatabase } from "../../../../../lib/server/db.ts";
import { takeNotice } from "../../../../../lib/server/delivery.ts";
import { readIntegrations } from "../../../../../lib/server/integrations.ts";
import { failed, refuse } from "../../../../../lib/server/route.ts";
import type { ShippingCompany } from "../../../../../lib/server/shipping.ts";

export const runtime = "nodejs";

// The settings do not change while the app runs.
let delivery: ShippingCompany | undefined;

// For the delivery company, not for a page: no session, the signature of the notice counts.
export async function POST(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  try {
    const database = await appDatabase();
    if (!database) return refuse(404, "missing");
    delivery ??= readIntegrations(process.env).delivery;
    return await takeNotice(request, (await params).provider, delivery,
      (sql, values) => database.query(null, sql, values));
  } catch (error) {
    return failed(error);
  }
}
