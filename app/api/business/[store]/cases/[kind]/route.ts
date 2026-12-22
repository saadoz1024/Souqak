import { app } from "../../../../../../lib/server/request.ts";
import { businessCases } from "../../../../../../lib/server/support.ts";

export const runtime = "nodejs";
type Context = { params: Promise<{ store: string; kind: string }> };

async function cases(request: Request, { params }: Context) {
  const at = await params;
  return businessCases(await app(), request, at.store, at.kind);
}

export { cases as GET, cases as POST };
