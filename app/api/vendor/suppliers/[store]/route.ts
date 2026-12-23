import { partners } from "../../../../../lib/server/business-profile.ts";
import { app } from "../../../../../lib/server/request.ts";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ store: string }> }) {
  return partners(await app(), request, "supplier", (await params).store);
}
