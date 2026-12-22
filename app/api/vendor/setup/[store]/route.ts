import { setup } from "../../../../../lib/server/applications.ts";
import { app } from "../../../../../lib/server/request.ts";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ store: string }> }) {
  return setup(await app(), request, (await params).store);
}
