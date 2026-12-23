import { app } from "../../../../lib/server/request.ts";
import { customerCases } from "../../../../lib/server/support.ts";

export const runtime = "nodejs";
type Context = { params: Promise<{ kind: string }> };

async function cases(request: Request, { params }: Context) {
  return customerCases(await app(), request, (await params).kind);
}

export { cases as GET, cases as POST };
