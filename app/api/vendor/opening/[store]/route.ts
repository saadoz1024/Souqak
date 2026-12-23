import { opening } from "../../../../../lib/server/opening.ts";
import { app } from "../../../../../lib/server/request.ts";

export const runtime = "nodejs";

async function own(request: Request, { params }: { params: Promise<{ store: string }> }) {
  return opening(await app(), request, (await params).store);
}

export { own as GET, own as POST };
