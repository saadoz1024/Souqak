import { app } from "../../../../../../../lib/server/request.ts";
import { businessCases } from "../../../../../../../lib/server/support.ts";

export const runtime = "nodejs";
type Context = { params: Promise<{ store: string; kind: string; case: string }> };

async function one(request: Request, { params }: Context) {
  const at = await params;
  return businessCases(await app(), request, at.store, at.kind, at.case);
}

export { one as GET, one as POST };
