import { app } from "../../../../../lib/server/request.ts";
import { customerCases } from "../../../../../lib/server/support.ts";

export const runtime = "nodejs";
type Context = { params: Promise<{ kind: string; case: string }> };

async function one(request: Request, { params }: Context) {
  const at = await params;
  return customerCases(await app(), request, at.kind, at.case);
}

export { one as GET, one as POST };
