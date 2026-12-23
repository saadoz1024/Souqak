import { businessProfile } from "../../../../../lib/server/business-profile.ts";
import { app } from "../../../../../lib/server/request.ts";

export const runtime = "nodejs";

async function own(request: Request, { params }: { params: Promise<{ store: string }> }) {
  return businessProfile(await app(), request, "supplier", (await params).store);
}

export { own as GET, own as POST };
