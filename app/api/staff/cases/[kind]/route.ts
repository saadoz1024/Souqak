import { app } from "../../../../../lib/server/request.ts";
import { staffCases } from "../../../../../lib/server/support.ts";

export const runtime = "nodejs";
type Context = { params: Promise<{ kind: string }> };

export async function GET(request: Request, { params }: Context) {
  return staffCases(await app(), request, (await params).kind);
}
