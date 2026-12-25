import { appDatabase } from "../../../../../lib/server/db.ts";
import { takeNotice } from "../../../../../lib/server/delivery.ts";
import { integrations } from "../../../../../lib/server/integrations.ts";
import { failed, refuse } from "../../../../../lib/server/route.ts";

export const runtime = "nodejs";

// For the delivery company, not for a page: no session, the signature of the notice counts.
export async function POST(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  try {
    const database = await appDatabase();
    if (!database) return refuse(404, "missing");
    return await takeNotice(request, (await params).provider, integrations().delivery,
      (sql, values) => database.query(null, sql, values));
  } catch (error) {
    return failed(error);
  }
}
